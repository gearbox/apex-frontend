import type { InfiniteData, QueryClient } from '@tanstack/svelte-query';
import apiClient from '$lib/api/client';
import { ApiRequestError, isPlainNotFound, parseApiError } from '$lib/api/errors';
import type { components } from '$lib/api/types';
import { dropChatStreamsForChat } from '$lib/studio/chat/chatStreams.svelte';
import { CHAT_LIMITS } from '$lib/studio/chat/chatLimits';
import { removeMemoryDraftsForChat } from './chatMemoryDrafts';
import { dropMemoryDraftFlowsForChat } from '$lib/studio/chat/chatMemoryDraftFlows.svelte';
import { studioKeys, studioScopes } from './studio';

type Chat = components['schemas']['ChatOut'];
type Message = components['schemas']['MessageOut'];
type ChatPage = components['schemas']['CursorPage_src.api.schemas.studio_chat.ChatOut_'];
type MessagePage = components['schemas']['CursorPage_src.api.schemas.studio_chat.MessageOut_'];
type ChatPages = InfiniteData<ChatPage, string | null>;
type MessagePages = InfiniteData<MessagePage, number | null>;
type MessageSource = 'event' | 'rest';

export const isChatFeatureOff = isPlainNotFound;

export const chatKeys = {
  chats: studioKeys.chats,
  chat: studioKeys.chat,
  chatMessages: studioKeys.chatMessages,
  chatMessage: studioKeys.chatMessage,
};

function isNotFound(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status_code === 404;
}

export function chatsInfiniteQueryOptions(artistId: string) {
  return {
    queryKey: studioKeys.chats(artistId),
    initialPageParam: null as string | null,
    retry: (failureCount: number, error: unknown) => !isNotFound(error) && failureCount < 2,
    queryFn: async ({ pageParam }: { pageParam: string | null }) => {
      const { data, error, response } = await apiClient.GET(
        '/v1/studio/artists/{artist_id}/chats',
        {
          params: {
            path: { artist_id: artistId },
            query: { limit: CHAT_LIMITS.pageSize, cursor: pageParam },
          },
        },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    getNextPageParam: (page: ChatPage) => page.next_cursor ?? undefined,
  };
}

export function chatQueryOptions(chatId: string) {
  return {
    queryKey: studioKeys.chat(chatId),
    enabled: Boolean(chatId),
    retry: (failureCount: number, error: unknown) => !isNotFound(error) && failureCount < 2,
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET('/v1/studio/chats/{chat_id}', {
        params: { path: { chat_id: chatId } },
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
  };
}

function parseBefore(cursor: string | null | undefined): number | null {
  if (cursor == null) return null;
  const before = Number.parseInt(cursor, 10);
  if (!Number.isSafeInteger(before) || String(before) !== cursor || before < 1) {
    throw new ApiRequestError({
      error: 'invalid_cursor',
      message: 'The chat message cursor is invalid.',
      status_code: 0,
    });
  }
  return before;
}

export function chatMessagesInfiniteQueryOptions(chatId: string) {
  return {
    queryKey: studioKeys.chatMessages(chatId),
    enabled: Boolean(chatId),
    initialPageParam: null as number | null,
    retry: (failureCount: number, error: unknown) => !isNotFound(error) && failureCount < 2,
    queryFn: async ({ pageParam }: { pageParam: number | null }) => {
      const { data, error, response } = await apiClient.GET('/v1/studio/chats/{chat_id}/messages', {
        params: {
          path: { chat_id: chatId },
          query: { limit: CHAT_LIMITS.pageSize, before: pageParam },
        },
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    getNextPageParam: (page: MessagePage) =>
      page.next_cursor == null ? undefined : parseBefore(page.next_cursor),
  };
}

function supersedes(incoming: number, known: number, source: MessageSource): boolean {
  return source === 'rest' ? incoming >= known : incoming > known;
}

function mergeMessagePages(
  data: MessagePages | undefined,
  incoming: Message,
  source: MessageSource,
): MessagePages | undefined {
  if (!data) return data;
  let found = false;
  const pages = data.pages.map((page) => {
    const items = page.items.map((item) => {
      if (item.id !== incoming.id) return item;
      found = true;
      return supersedes(incoming.revision, item.revision, source) ? incoming : item;
    });
    return { ...page, items };
  });
  if (!found && pages.length > 0) {
    const first = pages[0];
    if (first) {
      const items = [...first.items, incoming].sort((a, b) => b.position - a.position);
      pages[0] = { ...first, items };
    }
  }
  return { ...data, pages };
}

export function applyMessage(qc: QueryClient, message: Message, source: MessageSource): Message {
  const detailKey = studioKeys.chatMessage(message.id);
  const knownDetail = qc.getQueryData<Message>(detailKey);
  const pagesKey = studioKeys.chatMessages(message.chat_id);
  const pages = qc.getQueryData<MessagePages>(pagesKey);
  const knownListed = pages?.pages
    .flatMap((page) => page.items)
    .find((item) => item.id === message.id);
  const knownRevision = Math.max(knownDetail?.revision ?? 0, knownListed?.revision ?? 0);
  const accepted = !knownRevision || supersedes(message.revision, knownRevision, source);
  const effective = accepted ? message : (knownDetail ?? knownListed ?? message);

  if (!knownDetail || supersedes(message.revision, knownDetail.revision, source)) {
    qc.setQueryData(detailKey, effective);
  }
  if (pages) {
    qc.setQueryData<MessagePages>(
      pagesKey,
      mergeMessagePages(pages, effective, accepted ? source : 'event'),
    );
  }
  return effective;
}

export async function mergeSendPair(
  qc: QueryClient,
  chatId: string,
  pair: components['schemas']['SendOut'],
  createdChat = false,
): Promise<void> {
  const key = studioKeys.chatMessages(chatId);
  // A read that started before the POST committed must never land after the pair.
  await qc.cancelQueries({ queryKey: key, exact: true });
  applyMessage(qc, pair.user_message, 'rest');
  applyMessage(qc, pair.artist_message, 'rest');
  if (!qc.getQueryData<MessagePages>(key) && createdChat) {
    const items = [pair.artist_message, pair.user_message].sort((a, b) => b.position - a.position);
    qc.setQueryData<MessagePages>(key, {
      pages: [{ items, has_more: false, next_cursor: null, limit: CHAT_LIMITS.pageSize }],
      pageParams: [null],
    });
  }
  // Reads that start after the 202 must reconcile the list with server state.
  void qc.invalidateQueries({ queryKey: key, exact: true });
}

export async function fetchChatMessage(qc: QueryClient, messageId: string): Promise<Message> {
  return qc.fetchQuery({
    queryKey: studioKeys.chatMessage(messageId),
    staleTime: 0,
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET(
        '/v1/studio/chat-messages/{message_id}',
        {
          params: { path: { message_id: messageId } },
        },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return applyMessage(qc, data, 'rest');
    },
  });
}

export function pendingArtistMessages(qc: QueryClient): string[] {
  const found = new Set<string>();
  for (const query of qc.getQueryCache().findAll({ queryKey: studioKeys.all })) {
    for (const id of pendingArtistMessagesInQueryData(query.queryKey, query.state.data))
      found.add(id);
  }
  return [...found];
}

export function isChatMessageQueryKey(key: readonly unknown[]): boolean {
  return (
    key[0] === studioKeys.all[0] &&
    ((key[1] === 'chat' && key[3] === 'messages') || key[1] === 'chat-message')
  );
}

export function pendingArtistMessagesInQueryData(key: readonly unknown[], data: unknown): string[] {
  if (!isChatMessageQueryKey(key)) return [];
  const messages: readonly Message[] =
    key[1] === 'chat-message'
      ? data
        ? [data as Message]
        : []
      : ((data as MessagePages | undefined)?.pages.flatMap((page) => page.items) ?? []);
  return messages
    .filter((message) => message.role === 'artist' && message.status === 'pending')
    .map((message) => message.id);
}

export function chatLimitReached(
  pages: readonly { items: readonly Chat[] }[] | undefined,
  hasNextPage: boolean,
): boolean {
  return (
    (pages?.reduce((count, page) => count + page.items.length, 0) ?? 0) >=
      CHAT_LIMITS.chatsPerArtist && !hasNextPage
  );
}

export async function refetchPendingChatMessages(qc: QueryClient): Promise<void> {
  await Promise.all(
    pendingArtistMessages(qc).map((id) => fetchChatMessage(qc, id).catch(() => undefined)),
  );
}

export function isReplyPending(messages: readonly Message[]): boolean {
  const latestArtist = [...messages].reverse().find((message) => message.role === 'artist');
  return latestArtist?.status === 'pending';
}

export function orderedMessages(data: Pick<MessagePages, 'pages'> | undefined): Message[] {
  const byId = new Map<string, Message>();
  for (const message of data?.pages.flatMap((page) => page.items) ?? []) {
    const known = byId.get(message.id);
    if (!known || message.revision > known.revision) byId.set(message.id, message);
  }
  return [...byId.values()].sort((a, b) => a.position - b.position);
}

export function createChatMutationOptions(qc: QueryClient, artistId: string) {
  return {
    mutationKey: studioScopes.artistChats(artistId).split('.'),
    scope: { id: studioScopes.artistChats(artistId) },
    mutationFn: async (title: string) => {
      const { data, error, response } = await apiClient.POST(
        '/v1/studio/artists/{artist_id}/chats',
        { params: { path: { artist_id: artistId } }, body: { title } },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    onSuccess: (chat: Chat) => {
      qc.setQueryData(studioKeys.chat(chat.id), chat);
      void qc.invalidateQueries({ queryKey: studioKeys.chats(artistId) });
    },
  };
}

export function renameChatMutationOptions(qc: QueryClient, chatId: string) {
  const mutationKey = studioKeys.chat(chatId);
  return {
    mutationKey,
    scope: { id: studioScopes.chat(chatId) },
    mutationFn: async (title: string) => {
      const { data, error, response } = await apiClient.PATCH('/v1/studio/chats/{chat_id}', {
        params: { path: { chat_id: chatId } },
        body: { title },
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    onSuccess: (chat: Chat) => {
      qc.setQueryData(studioKeys.chat(chatId), chat);
      qc.setQueriesData<ChatPages>({ queryKey: studioKeys.chats(chat.artist_id) }, (old) =>
        old
          ? {
              ...old,
              pages: old.pages.map((page) => ({
                ...page,
                items: page.items.map((item) => (item.id === chatId ? { ...item, ...chat } : item)),
              })),
            }
          : old,
      );
      if (qc.isMutating({ mutationKey }) <= 1)
        void qc.invalidateQueries({ queryKey: studioKeys.chats(chat.artist_id) });
    },
  };
}

export function deleteChatMutationOptions(qc: QueryClient, chatId: string) {
  return {
    mutationKey: studioKeys.chat(chatId),
    scope: { id: studioScopes.chat(chatId) },
    mutationFn: async () => {
      const { error, response } = await apiClient.DELETE('/v1/studio/chats/{chat_id}', {
        params: { path: { chat_id: chatId } },
      });
      if (error && response.status !== 404) {
        throw new ApiRequestError(parseApiError(error, response.status));
      }
    },
    onSuccess: () => {
      const chat = qc.getQueryData<Chat>(studioKeys.chat(chatId));
      const listChat = qc
        .getQueryCache()
        .findAll({ queryKey: studioKeys.all })
        .flatMap((query) => {
          if (query.queryKey[1] !== 'artist' || query.queryKey[3] !== 'chats') return [];
          const data = query.state.data as ChatPages | undefined;
          return data?.pages.flatMap((page) => page.items) ?? [];
        })
        .find((item) => item.id === chatId);
      const knownChat = chat ?? listChat;
      const messageIds = [
        ...(qc.getQueryData<MessagePages>(studioKeys.chatMessages(chatId))?.pages ?? []).flatMap(
          (page) => page.items.map((message) => message.id),
        ),
      ];
      for (const query of qc.getQueryCache().findAll({ queryKey: studioKeys.all })) {
        if (query.queryKey[1] === 'chat-message') {
          const message = query.state.data as Message | undefined;
          if (message?.chat_id === chatId) messageIds.push(message.id);
        }
      }
      qc.removeQueries({ queryKey: studioKeys.chat(chatId) });
      qc.removeQueries({ queryKey: studioKeys.chatMessages(chatId) });
      for (const id of messageIds) qc.removeQueries({ queryKey: studioKeys.chatMessage(id) });
      removeMemoryDraftsForChat(qc, chatId);
      dropMemoryDraftFlowsForChat(chatId);
      dropChatStreamsForChat(chatId);
      if (knownChat) {
        qc.setQueriesData<ChatPages>({ queryKey: studioKeys.chats(knownChat.artist_id) }, (old) =>
          old
            ? {
                ...old,
                pages: old.pages.map((page) => ({
                  ...page,
                  items: page.items.filter((item) => item.id !== chatId),
                })),
              }
            : old,
        );
        void qc.invalidateQueries({ queryKey: studioKeys.chats(knownChat.artist_id) });
      }
    },
  };
}

export function sendMessageMutationOptions(
  qc: QueryClient,
  chatId: string,
  createdChat: () => boolean = () => false,
) {
  return {
    mutationKey: studioKeys.chat(chatId),
    scope: { id: studioScopes.chat(chatId) },
    mutationFn: async (body: components['schemas']['MessageCreate']) => {
      const { data, error, response } = await apiClient.POST(
        '/v1/studio/chats/{chat_id}/messages',
        { params: { path: { chat_id: chatId } }, body },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    onSuccess: async (pair: components['schemas']['SendOut']) => {
      await mergeSendPair(qc, chatId, pair, createdChat());
      void qc.invalidateQueries({ queryKey: studioKeys.chat(chatId), exact: true });
      const artistId = qc.getQueryData<Chat>(studioKeys.chat(chatId))?.artist_id;
      if (artistId) void qc.invalidateQueries({ queryKey: studioKeys.chats(artistId) });
    },
  };
}

export function sendChatMessage(
  qc: QueryClient,
  chatId: string,
  body: components['schemas']['MessageCreate'],
  createdChat = false,
): Promise<components['schemas']['SendOut']> {
  const mutation = qc.getMutationCache().build(
    qc,
    sendMessageMutationOptions(qc, chatId, () => createdChat),
  );
  return mutation.execute(body);
}
