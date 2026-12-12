import type { QueryClient } from '@tanstack/svelte-query';
import type { StudioMemoryDraftUpdatedPayload } from '$lib/api/events';
import {
  applyMemoryDraft,
  fetchMemoryDraft,
  pendingMemoryDrafts,
  type ChatMemoryDraft,
} from '$lib/queries/chatMemoryDrafts';
import { studioKeys } from '$lib/queries/studio';
import { attachWaitingFlow } from './chatMemoryDraftFlows.svelte';
import { notifyMemoryDraftFinished } from './memoryDraftTransitions';

export interface MemoryDraftEventSink {
  updated(payload: StudioMemoryDraftUpdatedPayload): void;
  reconcile(): Promise<void>;
  start(): void;
  dispose(): void;
}

function terminal(status: string | undefined): boolean {
  return status === 'complete' || status === 'failed';
}

export function createMemoryDraftEventSink(deps: {
  queryClient: QueryClient;
  userId: string;
  fetchDraft?: (id: string) => Promise<ChatMemoryDraft>;
  notify?: (draft: ChatMemoryDraft) => void;
}): MemoryDraftEventSink {
  const fetchDraft = deps.fetchDraft ?? ((id) => fetchMemoryDraft(deps.queryClient, id));
  const notify = deps.notify ?? notifyMemoryDraftFinished;
  const lastStatus = new Map<string, string>();
  const notified = new Set<string>();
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
    const previous = lastStatus.get(id);
    if (previous === 'pending' && terminal(draft.status)) notifyOnce(draft);
    lastStatus.set(id, draft.status);
  }

  async function read(id: string, wasCached: boolean): Promise<void> {
    if (disposed) return;
    try {
      const draft = await fetchDraft(id);
      const effective = applyMemoryDraft(deps.queryClient, draft, 'rest');
      if (!wasCached && terminal(effective.status)) notifyOnce(effective);
    } catch {
      // The next event, visible transition, or reconnect retries this read.
    }
  }

  return {
    updated(payload) {
      if (disposed) return;
      attachWaitingFlow(deps.userId, payload.source_message_id, payload.draft_id);
      const cached = deps.queryClient.getQueryData<ChatMemoryDraft>(
        studioKeys.memoryDraft(payload.draft_id),
      );
      if (payload.revision <= (cached?.revision ?? 0)) return;
      void read(payload.draft_id, cached !== undefined);
    },
    async reconcile() {
      if (disposed) return;
      await Promise.all(pendingMemoryDrafts(deps.queryClient).map((draft) => read(draft.id, true)));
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
      started = false;
    },
  };
}
