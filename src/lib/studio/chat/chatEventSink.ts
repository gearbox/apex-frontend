import type { QueryClient } from '@tanstack/svelte-query';
import type { StudioChatDeltaPayload, StudioChatMessageUpdatedPayload } from '$lib/api/events';
import { studioKeys } from '$lib/queries/studio';
import {
  fetchChatMessage,
  pendingArtistMessages,
  refetchPendingChatMessages,
} from '$lib/queries/studioChat';
import type { ChatStreams } from './chatStreams.svelte';

export interface ChatEventSink {
  delta(payload: StudioChatDeltaPayload): void;
  messageUpdated(payload: StudioChatMessageUpdatedPayload): void;
  reconcile(reason: 'connected' | 'poll' | 'visible'): Promise<void>;
}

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
}): ChatEventSink {
  const fetchMessage =
    deps.fetchMessage ?? (async (id) => void (await fetchChatMessage(deps.queryClient, id)));

  return {
    delta(payload) {
      deps.streams.delta(payload);
    },
    messageUpdated(payload) {
      if (deps.streams.updated(payload) !== 'fetch') return;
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
        return;
      }
      void fetchMessage(payload.message_id)
        .then(() => {
          const message = deps.queryClient.getQueryData<{ status: string }>(
            studioKeys.chatMessage(payload.message_id),
          );
          if (message?.status === 'complete' || message?.status === 'failed') {
            deps.streams.settle(payload.message_id);
          }
        })
        .catch(() => undefined);
    },
    async reconcile(reason) {
      try {
        if (reason === 'connected') deps.streams.markAllBroken();
        const pending = pendingArtistMessages(deps.queryClient);
        if (pending.length) {
          await refetchPendingChatMessages(deps.queryClient);
          for (const id of pending) {
            const message = deps.queryClient.getQueryData<{ status: string }>(
              studioKeys.chatMessage(id),
            );
            if (message?.status === 'complete' || message?.status === 'failed') {
              deps.streams.settle(id);
            }
          }
        }
      } catch {
        // Reconciliation is best-effort; another event or tick will retry it.
      }
    },
  };
}
