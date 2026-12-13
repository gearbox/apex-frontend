import { afterEach, describe, expect, it, vi } from 'vitest';
import { InfiniteQueryObserver, QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { components } from '$lib/api/types';
import { ApiRequestError } from '$lib/api/errors';
import { clearAllChatStreamsForTesting, getChatStreams } from '$lib/studio/chat/chatStreams.svelte';
import {
  makeChat,
  makeChatMemoryDraft,
  makeChatMessage,
  makeSendOut,
} from '../../mocks/factories/chat';
import { server } from '../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../mocks/config';
import { studioKeys, studioScopes } from './studio';
import {
  clearAllMemoryDraftFlowsForTesting,
  findFlow,
  getMemoryDraftFlow,
} from '$lib/studio/chat/chatMemoryDraftFlows.svelte';
import {
  applyMessage,
  chatLimitReached,
  chatKeys,
  chatMessagesInfiniteQueryOptions,
  chatsInfiniteQueryOptions,
  createChatMutationOptions,
  deleteChatMutationOptions,
  fetchChatMessage,
  isChatMessageQueryKey,
  isChatFeatureOff,
  isReplyPending,
  mergeSendPair,
  orderedMessages,
  pendingArtistMessages,
  pendingArtistMessagesInQueryData,
  refetchPendingChatMessages,
  renameChatMutationOptions,
  sendMessageMutationOptions,
} from './studioChat';

type Message = components['schemas']['MessageOut'];
type TestMessagePage = {
  items: Message[];
  limit: number;
  has_more: boolean;
  next_cursor: string | null;
};
const emptyPage = { items: [], limit: 30, has_more: false, next_cursor: null };

function message(id: string, overrides: Partial<Message> = {}): Message {
  return makeChatMessage({ id, chat_id: 'chat-1', ...overrides });
}

function messagePages(items: Message[][]) {
  return {
    pages: items.map((pageItems, index) => ({
      items: pageItems,
      limit: 30,
      has_more: index < items.length - 1,
      next_cursor: index < items.length - 1 ? String(pageItems.at(-1)?.position ?? 1) : null,
    })),
    pageParams: items.map((_, index) => (index === 0 ? null : index * 30)),
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function messageListOptions(queryFn: () => Promise<TestMessagePage>) {
  return {
    queryKey: studioKeys.chatMessages('chat-1'),
    initialPageParam: null as number | null,
    queryFn: async () => queryFn(),
    getNextPageParam: () => undefined,
    retry: false,
  };
}

function observeMessages(qc: QueryClient, queryFn: () => Promise<TestMessagePage>) {
  const observer = new InfiniteQueryObserver(qc, messageListOptions(queryFn));
  const unsubscribe = observer.subscribe(() => {});
  return { observer, unsubscribe };
}

function emptyMessagePage(): TestMessagePage {
  return { items: [], limit: 30, has_more: false, next_cursor: null };
}

afterEach(() => {
  vi.restoreAllMocks();
  clearAllChatStreamsForTesting();
  clearAllMemoryDraftFlowsForTesting();
});

describe('studio chat queries and cache', () => {
  it('computes the chat limit from all cached pages once', () => {
    const pages = [
      { items: Array.from({ length: 30 }, (_, index) => makeChat({ id: `chat-${index}` })) },
      { items: Array.from({ length: 20 }, (_, index) => makeChat({ id: `chat-${index + 30}` })) },
    ];
    expect(chatLimitReached(pages, false)).toBe(true);
    expect(chatLimitReached(pages, true)).toBe(false);
    expect(chatLimitReached([{ items: pages[0]!.items.slice(0, 29) }], false)).toBe(false);
  });

  it('uses stable artist, chat and message query keys', () => {
    expect(chatKeys.chats('artist-1')).toEqual([...studioKeys.artist('artist-1'), 'chats']);
    expect(chatKeys.chat('chat-1')).toEqual([...studioKeys.all, 'chat', 'chat-1']);
    expect(chatKeys.chatMessages('chat-1')).toEqual([...studioKeys.chat('chat-1'), 'messages']);
    expect(chatKeys.chatMessage('m-1')).toEqual([...studioKeys.all, 'chat-message', 'm-1']);
    expect(chatsInfiniteQueryOptions('artist-1').queryKey).toEqual(chatKeys.chats('artist-1'));
  });

  it('distinguishes chat off from artist and chat not-found errors', () => {
    expect(
      isChatFeatureOff(
        new ApiRequestError({ error: 'not_found', message: 'off', status_code: 404 }),
      ),
    ).toBe(true);
    expect(
      isChatFeatureOff(
        new ApiRequestError({ error: 'artist_not_found', message: 'missing', status_code: 404 }),
      ),
    ).toBe(false);
    expect(
      isChatFeatureOff(
        new ApiRequestError({ error: 'chat_not_found', message: 'missing', status_code: 404 }),
      ),
    ).toBe(false);
    expect(
      isChatFeatureOff(
        new ApiRequestError({ error: 'server_error', message: 'failed', status_code: 500 }),
      ),
    ).toBe(false);
  });

  it('parses the message next cursor to an integer and rejects malformed values', () => {
    const options = chatMessagesInfiniteQueryOptions('chat-1');
    expect(options.getNextPageParam({ ...emptyPage, next_cursor: '42' })).toBe(42);
    expect(() => options.getNextPageParam({ ...emptyPage, next_cursor: '42x' })).toThrow(
      ApiRequestError,
    );
  });

  it('applies REST at equal revisions, ignores stale event patches, and never lowers revisions', () => {
    const qc = new QueryClient();
    const key = studioKeys.chatMessages('chat-1');
    const old = message('m-1', { position: 2, revision: 4, content: '' });
    qc.setQueryData(key, messagePages([[old]]));
    qc.setQueryData(studioKeys.chatMessage('m-1'), old);
    applyMessage(qc, message('m-1', { position: 2, revision: 4, content: 'REST truth' }), 'rest');
    expect(orderedMessages(qc.getQueryData(key) as never)[0]?.content).toBe('REST truth');
    applyMessage(qc, message('m-1', { position: 2, revision: 4, content: 'equal event' }), 'event');
    expect(qc.getQueryData<Message>(studioKeys.chatMessage('m-1'))?.content).toBe('REST truth');
    applyMessage(qc, message('m-1', { position: 2, revision: 3, content: 'old REST' }), 'rest');
    expect(qc.getQueryData<Message>(studioKeys.chatMessage('m-1'))?.revision).toBe(4);
    qc.clear();
  });

  it('merges messages into every cached page and inserts unseen messages newest-first', () => {
    const qc = new QueryClient();
    const first = message('a', { position: 8 });
    const older = message('b', { position: 2 });
    qc.setQueryData(studioKeys.chatMessages('chat-1'), messagePages([[first], [older]]));
    applyMessage(qc, message('new', { position: 10 }), 'rest');
    const data = qc.getQueryData<{ pages: Array<{ items: Message[] }> }>(
      studioKeys.chatMessages('chat-1'),
    );
    expect(data?.pages[0]?.items.map((item) => item.position)).toEqual([10, 8]);
    expect(data?.pages[1]?.items.map((item) => item.position)).toEqual([2]);
    qc.clear();
  });

  it('seeds only the first-send pair, sorts ordered messages, and detects the newest pending reply', async () => {
    const qc = new QueryClient();
    const pair = makeSendOut('chat-1', { position: 1 }, { position: 2 });
    await mergeSendPair(qc, 'chat-1', pair, true);
    const seeded = qc.getQueryData<{ pages: Array<{ items: Message[] }> }>(
      studioKeys.chatMessages('chat-1'),
    );
    expect(seeded?.pages[0]?.items.map((item) => item.id)).toEqual([
      pair.artist_message.id,
      pair.user_message.id,
    ]);
    expect(orderedMessages(seeded as never).map((item) => item.position)).toEqual([1, 2]);
    expect(isReplyPending(orderedMessages(seeded as never))).toBe(true);
    qc.removeQueries({ queryKey: studioKeys.chatMessages('chat-1') });
    await mergeSendPair(qc, 'chat-1', pair, false);
    expect(qc.getQueryData(studioKeys.chatMessages('chat-1'))).toBeUndefined();
    qc.clear();
  });

  it('a stale first read that lands after the 202 does not wipe the pair', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const pair = makeSendOut(
      'chat-1',
      { id: 'user-1', position: 1 },
      { id: 'artist-1', position: 2 },
    );
    const staleRead = deferred<TestMessagePage>();
    const page = {
      items: [pair.artist_message, pair.user_message],
      limit: 30,
      has_more: false,
      next_cursor: null,
    };
    let calls = 0;
    const { observer, unsubscribe } = observeMessages(qc, async () => {
      calls += 1;
      return calls === 1 ? staleRead.promise : page;
    });
    await vi.waitFor(() => expect(calls).toBe(1));

    await sendMessageMutationOptions(qc, 'chat-1', () => true).onSuccess(pair);
    staleRead.resolve(emptyMessagePage());
    await vi.waitFor(() => expect(observer.getCurrentResult().isFetching).toBe(false));
    await vi.waitFor(() => {
      expect(
        orderedMessages(observer.getCurrentResult().data as never).map((item) => item.id),
      ).toEqual(['user-1', 'artist-1']);
    });
    expect(calls).toBe(2);

    unsubscribe();
    qc.clear();
  });

  it('a first read that finished before the 202 is merged, then refreshed', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const pair = makeSendOut(
      'chat-1',
      { id: 'user-1', position: 1 },
      { id: 'artist-1', position: 2 },
    );
    const page = {
      items: [pair.artist_message, pair.user_message],
      limit: 30,
      has_more: false,
      next_cursor: null,
    };
    let calls = 0;
    const { observer, unsubscribe } = observeMessages(qc, async () => {
      calls += 1;
      return calls === 1 ? emptyMessagePage() : page;
    });
    await vi.waitFor(() => expect(observer.getCurrentResult().data?.pages[0]?.items).toEqual([]));

    await sendMessageMutationOptions(qc, 'chat-1', () => true).onSuccess(pair);
    await vi.waitFor(() => expect(calls).toBe(2));
    await vi.waitFor(() => {
      expect(
        orderedMessages(observer.getCurrentResult().data as never).map((item) => item.id),
      ).toEqual(['user-1', 'artist-1']);
    });

    unsubscribe();
    qc.clear();
  });

  it('an existing chat cancels an in-flight refetch and reads the list again after the send', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const key = studioKeys.chatMessages('chat-1');
    const existing = message('existing', { position: 1 });
    qc.setQueryData(key, messagePages([[existing]]));
    const pair = makeSendOut(
      'chat-1',
      { id: 'user-1', position: 2 },
      { id: 'artist-1', position: 3 },
    );
    const staleRead = deferred<TestMessagePage>();
    const page = {
      items: [pair.artist_message, pair.user_message, existing],
      limit: 30,
      has_more: false,
      next_cursor: null,
    };
    let calls = 0;
    const { observer, unsubscribe } = observeMessages(qc, async () => {
      calls += 1;
      return calls === 1 ? staleRead.promise : page;
    });
    await vi.waitFor(() => expect(calls).toBe(1));

    await sendMessageMutationOptions(qc, 'chat-1').onSuccess(pair);
    await vi.waitFor(() => expect(calls).toBe(2));
    staleRead.resolve(emptyMessagePage());
    await vi.waitFor(() => {
      expect(
        orderedMessages(observer.getCurrentResult().data as never).map((item) => item.id),
      ).toEqual(['existing', 'user-1', 'artist-1']);
    });

    unsubscribe();
    qc.clear();
  });

  it('an inactive list with a read in flight is cancelled, not overwritten', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const key = studioKeys.chatMessages('chat-1');
    const pair = makeSendOut(
      'chat-1',
      { id: 'user-1', position: 1 },
      { id: 'artist-1', position: 2 },
    );
    const staleRead = deferred<TestMessagePage>();
    let calls = 0;
    const options = messageListOptions(async () => {
      calls += 1;
      return staleRead.promise;
    });
    const request = qc.fetchInfiniteQuery(options).catch(() => undefined);
    await vi.waitFor(() => expect(calls).toBe(1));

    await sendMessageMutationOptions(qc, 'chat-1', () => true).onSuccess(pair);
    staleRead.resolve(emptyMessagePage());
    await request;
    await Promise.resolve();
    expect(calls).toBe(1);
    expect(orderedMessages(qc.getQueryData(key) as never).map((item) => item.id)).toEqual([
      'user-1',
      'artist-1',
    ]);
    qc.clear();
  });

  it('the chat detail and message list invalidations are exact', async () => {
    const qc = new QueryClient();
    const pair = makeSendOut('chat-1');
    const invalidate = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    await sendMessageMutationOptions(qc, 'chat-1').onSuccess(pair);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: studioKeys.chat('chat-1'), exact: true });
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: studioKeys.chatMessages('chat-1'),
      exact: true,
    });
    qc.clear();
  });

  it('deduplicates pages by id using the highest revision', () => {
    const low = message('same', { position: 1, revision: 1, content: 'old' });
    const high = message('same', { position: 1, revision: 2, content: 'new' });
    const result = orderedMessages(messagePages([[low], [high]]) as never);
    expect(result).toHaveLength(1);
    expect(result[0]?.content).toBe('new');
  });

  it('scans pending artist messages in pages and details and skips empty recovery ticks', async () => {
    const qc = new QueryClient();
    const pendingPage = message('p-1', { role: 'artist', status: 'pending', position: 2 });
    const pendingDetail = message('p-2', { role: 'artist', status: 'pending', position: 4 });
    qc.setQueryData(studioKeys.chatMessages('chat-1'), messagePages([[pendingPage]]));
    qc.setQueryData(studioKeys.chatMessage('p-2'), pendingDetail);
    expect(pendingArtistMessages(qc).sort()).toEqual(['p-1', 'p-2']);
    let requests = 0;
    server.use(
      http.get(`${BASE}/v1/studio/chat-messages/:message_id`, () => {
        requests += 1;
        return HttpResponse.json(pendingDetail);
      }),
    );
    await refetchPendingChatMessages(new QueryClient());
    expect(requests).toBe(0);
    qc.clear();
  });

  it('recognizes chat message keys and extracts pending ids from the matching query data', () => {
    const pending = message('pending-in-page', { role: 'artist', status: 'pending' });
    const detail = message('pending-detail', { role: 'artist', status: 'pending' });
    expect(isChatMessageQueryKey(studioKeys.chatMessages('chat-1'))).toBe(true);
    expect(isChatMessageQueryKey(studioKeys.chatMessage(detail.id))).toBe(true);
    expect(isChatMessageQueryKey(studioKeys.chat('chat-1'))).toBe(false);
    expect(
      pendingArtistMessagesInQueryData(
        studioKeys.chatMessages('chat-1'),
        messagePages([[pending]]),
      ),
    ).toEqual([pending.id]);
    expect(pendingArtistMessagesInQueryData(studioKeys.chatMessage(detail.id), detail)).toEqual([
      detail.id,
    ]);
    expect(pendingArtistMessagesInQueryData(['studio', 'artists'], { items: [pending] })).toEqual(
      [],
    );
  });

  it('fetchChatMessage joins a query detail and applies the REST result to the list', async () => {
    const qc = new QueryClient();
    const latest = message('m-rest', {
      position: 2,
      role: 'artist',
      status: 'complete',
      revision: 3,
      content: 'finished',
    });
    qc.setQueryData(
      studioKeys.chatMessages('chat-1'),
      messagePages([
        [
          message('u', { position: 1 }),
          message('m-rest', { id: 'm-rest', position: 2, role: 'artist', status: 'pending' }),
        ],
      ]),
    );
    server.use(http.get(`${BASE}/v1/studio/chat-messages/m-rest`, () => HttpResponse.json(latest)));
    await fetchChatMessage(qc, 'm-rest');
    expect(qc.getQueryData<Message>(studioKeys.chatMessage('m-rest'))?.content).toBe('finished');
    qc.clear();
  });

  it('scopes create, rename, delete and send mutations by artist or chat', () => {
    const qc = new QueryClient();
    expect(createChatMutationOptions(qc, 'artist-1').scope?.id).toBe(
      studioScopes.artistChats('artist-1'),
    );
    expect(renameChatMutationOptions(qc, 'chat-1').scope?.id).toBe(studioScopes.chat('chat-1'));
    expect(deleteChatMutationOptions(qc, 'chat-1').scope?.id).toBe(studioScopes.chat('chat-1'));
    expect(sendMessageMutationOptions(qc, 'chat-1').scope?.id).toBe(studioScopes.chat('chat-1'));
    qc.clear();
  });

  it('renames an item in place while preserving cached pages and their cursors', async () => {
    const qc = new QueryClient();
    const chat = makeChat({ id: 'chat-ren', artist_id: 'artist-ren' });
    const second = makeChat({ id: 'chat-other', artist_id: 'artist-ren', title: 'Keep this' });
    qc.setQueryData(studioKeys.chat(chat.id), chat);
    qc.setQueryData(studioKeys.chats(chat.artist_id), {
      pages: [{ items: [chat, second], limit: 30, has_more: true, next_cursor: '30' }],
      pageParams: [null],
    });
    const rename = renameChatMutationOptions(qc, chat.id);
    server.use(
      http.patch(`${BASE}/v1/studio/chats/chat-ren`, () =>
        HttpResponse.json({ ...chat, title: 'Renamed' }),
      ),
    );
    const updated = await rename.mutationFn('Renamed');
    rename.onSuccess(updated);
    const page = qc.getQueryData<{ pages: Array<{ items: (typeof chat)[]; next_cursor: string }> }>(
      studioKeys.chats(chat.artist_id),
    )?.pages[0];
    expect(page?.items.map((item) => item.title)).toEqual(['Renamed', 'Keep this']);
    expect(page?.next_cursor).toBe('30');
    qc.clear();
  });

  it('deletes cached chat details, messages, list rows and stream entries', async () => {
    const qc = new QueryClient();
    const chat = makeChat({ id: 'chat-delete', artist_id: 'artist-delete' });
    const userMessage = message('u-delete', { chat_id: chat.id, position: 1 });
    const artistMessage = message('a-delete', {
      chat_id: chat.id,
      position: 2,
      role: 'artist',
      status: 'pending',
    });
    qc.setQueryData(studioKeys.chat(chat.id), chat);
    qc.setQueryData(studioKeys.chats(chat.artist_id), {
      pages: [{ items: [chat], limit: 30, has_more: false, next_cursor: null }],
      pageParams: [null],
    });
    qc.setQueryData(studioKeys.chatMessages(chat.id), messagePages([[userMessage, artistMessage]]));
    qc.setQueryData(studioKeys.chatMessage(artistMessage.id), artistMessage);
    const chatDraft = makeChatMemoryDraft({ id: 'draft-delete', chat_id: chat.id });
    qc.setQueryData(studioKeys.memoryDraft(chatDraft.id), chatDraft);
    getMemoryDraftFlow('u', {
      messageId: userMessage.id,
      chatId: chat.id,
      artistId: chat.artist_id,
    });
    getChatStreams('u').delta({
      chat_id: chat.id,
      message_id: artistMessage.id,
      seq: 1,
      text: 'partial',
    });
    server.use(
      http.delete(
        `${BASE}/v1/studio/chats/chat-delete`,
        () => new HttpResponse(null, { status: 204 }),
      ),
    );
    const options = deleteChatMutationOptions(qc, chat.id);
    await qc.getMutationCache().build(qc, options).execute(undefined);
    expect(qc.getQueryData(studioKeys.chat(chat.id))).toBeUndefined();
    expect(qc.getQueryData(studioKeys.chatMessages(chat.id))).toBeUndefined();
    expect(qc.getQueryData(studioKeys.chatMessage(artistMessage.id))).toBeUndefined();
    expect(qc.getQueryData(studioKeys.memoryDraft(chatDraft.id))).toBeUndefined();
    expect(findFlow('u', userMessage.id)).toBeUndefined();
    expect(
      qc.getQueryData<{ pages: Array<{ items: unknown[] }> }>(studioKeys.chats(chat.artist_id))
        ?.pages[0]?.items,
    ).toEqual([]);
    expect(getChatStreams('u').view(artistMessage.id).text).toBe('');
    qc.clear();
  });
});
