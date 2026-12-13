import type { QueryClient } from '@tanstack/svelte-query';
import type { StudioMemoryDraftUpdatedPayload } from '$lib/api/events';
import {
  applyMemoryDraft,
  fetchMemoryDraft,
  pendingMemoryDrafts,
  type ChatMemoryDraft,
} from '$lib/queries/chatMemoryDrafts';
import { studioKeys } from '$lib/queries/studio';
import { routeDraftFrame } from './chatMemoryDraftFlows.svelte';
import { notifyMemoryDraftFinished } from './memoryDraftTransitions';

export interface MemoryDraftEventSink {
  updated(payload: StudioMemoryDraftUpdatedPayload): void;
  reconcile(): Promise<void>;
  start(): void;
  dispose(): void;
}

const MAX_CATCH_UP_READS = 3;

export const NOOP_MEMORY_DRAFT_SINK: MemoryDraftEventSink = {
  updated: () => undefined,
  reconcile: () => Promise.resolve(),
  start: () => undefined,
  dispose: () => undefined,
};

function terminal(status: string | undefined): boolean {
  return status === 'complete' || status === 'failed';
}

export function createMemoryDraftEventSink(deps: {
  queryClient: QueryClient;
  userId: string;
  fetchDraft?: (id: string) => Promise<ChatMemoryDraft>;
  notify?: (draft: ChatMemoryDraft) => void;
  sleep?: (ms: number) => Promise<void>;
}): MemoryDraftEventSink {
  const fetchDraft = deps.fetchDraft ?? ((id) => fetchMemoryDraft(deps.queryClient, id));
  const notify = deps.notify ?? notifyMemoryDraftFinished;
  const sleep =
    deps.sleep ?? ((ms) => new Promise((resolve) => globalThis.setTimeout(resolve, ms)));
  const lastStatus = new Map<string, string>();
  const notified = new Set<string>();
  const wanted = new Map<string, number>();
  const inflight = new Map<string, Promise<void>>();
  const uncachedAtFirstFrame = new Map<string, boolean>();
  let unsubscribe: (() => void) | null = null;
  let started = false;
  let disposed = false;

  function notifyOnce(draft: ChatMemoryDraft): void {
    if (!terminal(draft.status) || notified.has(draft.id)) return;
    notified.add(draft.id);
    notify(draft);
  }

  function observeCache(id: string, draft: ChatMemoryDraft | undefined): void {
    if (!draft || draft.id !== id) return;
    if (draft.status === 'pending') {
      routeDraftFrame(deps.userId, draft.source_message_id, draft.id);
    }
    const previous = lastStatus.get(id);
    if (previous === 'pending' && terminal(draft.status)) notifyOnce(draft);
    lastStatus.set(id, draft.status);
  }

  async function readUntilCurrent(id: string): Promise<void> {
    if (disposed) return;
    for (let attempt = 0; attempt <= MAX_CATCH_UP_READS && !disposed; attempt += 1) {
      if (attempt > 0) await sleep(250 * attempt);
      if (disposed) return;
      try {
        const draft = await fetchDraft(id);
        if (disposed) return;
        const effective = applyMemoryDraft(deps.queryClient, draft, 'rest');
        if (uncachedAtFirstFrame.get(id) && terminal(effective.status)) notifyOnce(effective);
        if (effective.revision >= (wanted.get(id) ?? 0)) return;
      } catch {
        // The next event, visible transition, or reconnect retries this read.
        return;
      }
    }
  }

  function ensureRead(id: string): Promise<void> {
    const running = inflight.get(id);
    if (running) return running;
    const run = readUntilCurrent(id).finally(() => inflight.delete(id));
    inflight.set(id, run);
    return run;
  }

  return {
    updated(payload) {
      if (disposed) return;
      routeDraftFrame(deps.userId, payload.source_message_id, payload.draft_id);
      const cached = deps.queryClient.getQueryData<ChatMemoryDraft>(
        studioKeys.memoryDraft(payload.draft_id),
      );
      if (!uncachedAtFirstFrame.has(payload.draft_id)) {
        uncachedAtFirstFrame.set(payload.draft_id, cached === undefined);
      }
      wanted.set(payload.draft_id, Math.max(wanted.get(payload.draft_id) ?? 0, payload.revision));
      if (payload.revision <= (cached?.revision ?? 0)) return;
      void ensureRead(payload.draft_id);
    },
    async reconcile() {
      if (disposed) return;
      await Promise.all(pendingMemoryDrafts(deps.queryClient).map((draft) => ensureRead(draft.id)));
    },
    start() {
      if (started || disposed) return;
      started = true;
      try {
        for (const query of deps.queryClient
          .getQueryCache()
          .findAll({ queryKey: studioKeys.all })) {
          if (query.queryKey[1] !== 'memory-draft' || typeof query.queryKey[2] !== 'string')
            continue;
          observeCache(query.queryKey[2], query.state.data as ChatMemoryDraft | undefined);
        }
        unsubscribe = deps.queryClient.getQueryCache().subscribe((event) => {
          if (event.type !== 'updated') return;
          const key = event.query.queryKey;
          if (
            key[0] !== studioKeys.all[0] ||
            key[1] !== 'memory-draft' ||
            typeof key[2] !== 'string'
          )
            return;
          observeCache(key[2], event.query.state.data as ChatMemoryDraft | undefined);
        });
      } catch {
        // Reconnect reconciliation remains available if a host provides a partial cache.
      }
      void this.reconcile();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribe?.();
      unsubscribe = null;
      lastStatus.clear();
      notified.clear();
      wanted.clear();
      inflight.clear();
      uncachedAtFirstFrame.clear();
      started = false;
    },
  };
}
