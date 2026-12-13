import type { QueryClient } from '@tanstack/svelte-query';
import type { StudioChatDeltaPayload, StudioChatMessageUpdatedPayload } from '$lib/api/events';
import { studioKeys } from '$lib/queries/studio';
import {
  fetchChatMessage,
  isChatMessageQueryKey,
  pendingArtistMessages,
  pendingArtistMessagesInQueryData,
} from '$lib/queries/studioChat';
import type { ChatStreams } from './chatStreams.svelte';

export const CHAT_WATCH_TICK_MS = 5_000;
export const CHAT_SILENCE_MS = 10_000;
export const CHAT_RETRY_BASE_MS = 5_000;
export const CHAT_RETRY_MAX_MS = 30_000;

export interface ChatClock {
  now(): number;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface ChatEventSink {
  delta(payload: StudioChatDeltaPayload): void;
  messageUpdated(payload: StudioChatMessageUpdatedPayload): void;
  reconcile(reason: 'connected' | 'visible'): Promise<void>;
  start(): void;
  dispose(): void;
}

export const NOOP_CHAT_SINK: ChatEventSink = {
  delta: () => undefined,
  messageUpdated: () => undefined,
  reconcile: () => Promise.resolve(),
  start: () => undefined,
  dispose: () => undefined,
};

interface PendingRead {
  firstSeenAt: number;
  attempts: number;
  nextAttemptAt: number;
}

const defaultClock: ChatClock = {
  now: () => Date.now(),
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
  clearInterval: (handle) => globalThis.clearInterval(handle as ReturnType<typeof setInterval>),
};

function messageIsCached(queryClient: QueryClient, messageId: string, chatId: string): boolean {
  if (queryClient.getQueryData(studioKeys.chatMessage(messageId))) return true;
  const pages = queryClient.getQueryData<{
    pages: Array<{ items: Array<{ id: string; chat_id: string }> }>;
  }>(studioKeys.chatMessages(chatId));
  return (
    pages?.pages.some((page) => page.items.some((message) => message.id === messageId)) ?? false
  );
}

export function createChatEventSink(deps: {
  queryClient: QueryClient;
  streams: ChatStreams;
  fetchMessage?: (id: string) => Promise<void>;
  clock?: ChatClock;
}): ChatEventSink {
  const clock = deps.clock ?? defaultClock;
  const fetchMessage =
    deps.fetchMessage ?? (async (id) => void (await fetchChatMessage(deps.queryClient, id)));
  const pendingReads = new Map<string, PendingRead>();
  const inFlight = new Set<string>();
  const rereadAfterFlight = new Set<string>();
  const forcedDue = new Set<string>();
  let timer: unknown = null;
  let unsubscribeCache: (() => void) | null = null;
  let disposed = false;

  function getOrCreate(id: string, now = clock.now()): PendingRead {
    let read = pendingReads.get(id);
    if (!read) {
      read = { firstSeenAt: now, attempts: 0, nextAttemptAt: now };
      pendingReads.set(id, read);
    }
    return read;
  }

  function rememberPending(): void {
    try {
      const now = clock.now();
      for (const id of pendingArtistMessages(deps.queryClient)) getOrCreate(id, now);
    } catch {
      // A cache update can race session teardown; the next tick will scan the current cache.
    }
  }

  function rememberQueryMessages(key: readonly unknown[], data: unknown): void {
    try {
      const now = clock.now();
      for (const id of pendingArtistMessagesInQueryData(key, data)) getOrCreate(id, now);
    } catch {
      // A cache update can race session teardown; the next tick will scan the current cache.
    }
  }

  function isTerminal(id: string): boolean {
    const status = deps.queryClient.getQueryData<{ status?: string }>(
      studioKeys.chatMessage(id),
    )?.status;
    return status === 'complete' || status === 'failed';
  }

  async function readMessage(id: string): Promise<void> {
    if (disposed) return;
    if (inFlight.has(id)) {
      rereadAfterFlight.add(id);
      return;
    }
    forcedDue.delete(id);
    const read = getOrCreate(id);
    inFlight.add(id);
    try {
      await fetchMessage(id);
      if (isTerminal(id)) {
        deps.streams.settle(id);
        pendingReads.delete(id);
      } else {
        const now = clock.now();
        read.firstSeenAt = now;
        read.attempts = 0;
        read.nextAttemptAt = now + CHAT_SILENCE_MS;
      }
    } catch {
      const now = clock.now();
      read.attempts += 1;
      const delay = Math.min(CHAT_RETRY_BASE_MS * 2 ** (read.attempts - 1), CHAT_RETRY_MAX_MS);
      read.nextAttemptAt = now + delay;
    } finally {
      inFlight.delete(id);
      if (!disposed && rereadAfterFlight.delete(id) && !isTerminal(id)) void readMessage(id);
    }
  }

  async function tick(): Promise<void> {
    if (disposed) return;
    try {
      const now = clock.now();
      const pending = new Set(pendingArtistMessages(deps.queryClient));
      const terminal = new Set(deps.streams.terminalMessageIds());

      for (const id of pending) getOrCreate(id, now);
      for (const id of terminal) getOrCreate(id, now);
      for (const id of pendingReads.keys()) {
        if (!pending.has(id) && !terminal.has(id)) {
          pendingReads.delete(id);
          forcedDue.delete(id);
        }
      }

      const due = [...new Set([...pending, ...terminal])].filter((id) => {
        if (inFlight.has(id)) return false;
        const read = pendingReads.get(id);
        if (!read || now < read.nextAttemptAt) return false;
        const lastActivity = Math.max(read.firstSeenAt, deps.streams.lastActivity(id) ?? 0);
        return forcedDue.has(id) || terminal.has(id) || now - lastActivity >= CHAT_SILENCE_MS;
      });
      await Promise.all(due.map((id) => readMessage(id)));
    } catch {
      // Cache scanning is best-effort; the next watchdog tick retries it.
    }
  }

  function markPendingDue(): void {
    const now = clock.now();
    for (const id of pendingArtistMessages(deps.queryClient)) {
      const read = getOrCreate(id, now);
      read.firstSeenAt = now - CHAT_SILENCE_MS;
      read.nextAttemptAt = now;
      forcedDue.add(id);
    }
    for (const id of deps.streams.terminalMessageIds()) {
      const read = getOrCreate(id, now);
      read.firstSeenAt = now - CHAT_SILENCE_MS;
      read.nextAttemptAt = now;
      forcedDue.add(id);
    }
  }

  return {
    delta(payload) {
      deps.streams.delta(payload);
    },
    messageUpdated(payload) {
      if (deps.streams.updated(payload) !== 'fetch') return;
      getOrCreate(payload.message_id);
      if (!messageIsCached(deps.queryClient, payload.message_id, payload.chat_id)) {
        void deps.queryClient.invalidateQueries({
          queryKey: studioKeys.chatMessages(payload.chat_id),
        });
        void deps.queryClient.invalidateQueries({
          predicate: (query) =>
            query.queryKey[0] === studioKeys.all[0] &&
            query.queryKey[1] === 'artist' &&
            query.queryKey[3] === 'chats',
        });
      }
      void readMessage(payload.message_id);
    },
    async reconcile(reason) {
      if (disposed) return;
      try {
        if (reason === 'connected') deps.streams.markAllBroken();
        markPendingDue();
        await tick();
      } catch {
        // Reconciliation is best-effort; the watchdog will scan again on its next tick.
      }
    },
    start() {
      if (disposed || timer !== null) return;
      try {
        unsubscribeCache = deps.queryClient.getQueryCache().subscribe((event) => {
          if (event.type !== 'updated' || !isChatMessageQueryKey(event.query.queryKey)) return;
          rememberQueryMessages(event.query.queryKey, event.query.state.data);
        });
      } catch {
        // The interval remains the fallback if a test or host provides a partial query client.
      }
      rememberPending();
      timer = clock.setInterval(() => void tick(), CHAT_WATCH_TICK_MS);
      void tick();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribeCache?.();
      unsubscribeCache = null;
      if (timer !== null) clock.clearInterval(timer);
      timer = null;
      pendingReads.clear();
      rereadAfterFlight.clear();
      forcedDue.clear();
    },
  };
}
