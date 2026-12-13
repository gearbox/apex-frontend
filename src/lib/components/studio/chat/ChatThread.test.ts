import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import { setAuth, clearAuth } from '$lib/stores/auth';
import { makeUserProfile } from '../../../../mocks/factories/user';
import { makeChatMessage } from '../../../../mocks/factories/chat';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { makeChat } from '../../../../mocks/factories/chat';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { getChatStreams, clearAllChatStreamsForTesting } from '$lib/studio/chat/chatStreams.svelte';
import { applyMessage } from '$lib/queries/studioChat';
import { createChatEventSink, type ChatClock } from '$lib/studio/chat/chatEventSink';
import {
  getInterviewComposer,
  clearAllInterviewComposersForTesting,
} from '$lib/studio/chat/interviewComposer.svelte';
import ChatThread from './ChatThread.svelte';
import ChatThreadRecoveryHarness from './ChatThreadRecoveryHarness.svelte';
import * as m from '$paraglide/messages';

async function mountPendingThread(chatId: string, userId: string) {
  const user = makeUserProfile({ id: userId });
  setAuth(
    { accessToken: 'a', refreshToken: 'r', expiresAt: 'later', contentCookieExpiresAt: 'later' },
    user,
  );
  const question = makeChatMessage({
    id: `${chatId}-question`,
    chat_id: chatId,
    position: 1,
    role: 'user',
    content: `${chatId} question`,
  });
  const pending = makeChatMessage({
    id: `${chatId}-reply`,
    chat_id: chatId,
    position: 2,
    role: 'artist',
    status: 'pending',
    content: '',
    finished_at: null,
  });
  server.use(
    http.get(`${BASE}/v1/studio/chats/${chatId}/messages`, () =>
      HttpResponse.json({
        items: [pending, question],
        limit: 30,
        has_more: false,
        next_cursor: null,
      }),
    ),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(QueryHarness, {
    props: {
      component: ChatThread as Component<object>,
      componentProps: {
        chatId,
        artistId: 'artist-1',
        composer: getInterviewComposer(user.id, chatId),
      },
      client,
    },
  });
  await screen.findByText(question.content);
  const scrollArea = screen.getByRole('log').parentElement as HTMLDivElement;
  return { client, pending, scrollArea, streams: getChatStreams(user.id) };
}

function setScrollMetrics(scrollArea: HTMLDivElement, height: number, top: number): () => void {
  let scrollHeight = height;
  Object.defineProperties(scrollArea, {
    scrollHeight: { configurable: true, get: () => scrollHeight },
    clientHeight: { configurable: true, value: 400 },
    scrollTop: { configurable: true, writable: true, value: top },
  });
  return () => {
    scrollHeight = height + 300;
  };
}

function finishPendingReply(
  client: QueryClient,
  streams: ReturnType<typeof getChatStreams>,
  pending: ReturnType<typeof makeChatMessage>,
): void {
  applyMessage(
    client,
    { ...pending, status: 'complete', content: 'A finished reply', revision: 2 },
    'rest',
  );
  streams.updated({
    chat_id: pending.chat_id,
    message_id: pending.id,
    status: 'complete',
    revision: 2,
  });
}

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  clearAuth();
  clearAllChatStreamsForTesting();
  clearAllInterviewComposersForTesting();
});

describe('ChatThread', () => {
  it('offers one message actions button on complete messages only', async () => {
    const user = makeUserProfile({ id: 'chat-actions-user' });
    setAuth(
      { accessToken: 'a', refreshToken: 'r', expiresAt: 'later', contentCookieExpiresAt: 'later' },
      user,
    );
    const items = [
      makeChatMessage({ id: 'action-user', chat_id: 'chat-actions', position: 1, role: 'user' }),
      makeChatMessage({
        id: 'action-artist',
        chat_id: 'chat-actions',
        position: 2,
        role: 'artist',
      }),
      makeChatMessage({
        id: 'action-pending',
        chat_id: 'chat-actions',
        position: 3,
        role: 'artist',
        status: 'pending',
        content: '',
        finished_at: null,
      }),
      makeChatMessage({
        id: 'action-failed',
        chat_id: 'chat-actions',
        position: 4,
        role: 'artist',
        status: 'failed',
        content: '',
      }),
    ];
    server.use(
      http.get(`${BASE}/v1/studio/chats/chat-actions/messages`, () =>
        HttpResponse.json({ items, limit: 30, has_more: false, next_cursor: null }),
      ),
    );
    render(QueryHarness, {
      props: {
        component: ChatThread as Component<object>,
        componentProps: {
          chatId: 'chat-actions',
          artistId: 'artist-1',
          composer: getInterviewComposer(user.id, 'chat-actions'),
        },
        client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
      },
    });
    const actions = await screen.findAllByRole('button', { name: m.studio_chat_message_actions() });
    expect(actions).toHaveLength(2);
  });

  it('renders early stream frames after the pending message arrives in the cache', async () => {
    const user = makeUserProfile({ id: 'chat-thread-user' });
    setAuth(
      { accessToken: 'a', refreshToken: 'r', expiresAt: 'later', contentCookieExpiresAt: 'later' },
      user,
    );
    getChatStreams(user.id).delta({
      chat_id: 'chat-thread-1',
      message_id: 'artist-early',
      seq: 1,
      text: 'A streamed answer',
    });
    const userMessage = makeChatMessage({
      id: 'user-early',
      chat_id: 'chat-thread-1',
      position: 1,
      content: 'Question',
      role: 'user',
    });
    const artistMessage = makeChatMessage({
      id: 'artist-early',
      chat_id: 'chat-thread-1',
      position: 2,
      content: '',
      role: 'artist',
      status: 'pending',
      finished_at: null,
    });
    server.use(
      http.get(`${BASE}/v1/studio/chats/chat-thread-1/messages`, () =>
        HttpResponse.json({
          items: [artistMessage, userMessage],
          limit: 30,
          has_more: false,
          next_cursor: null,
        }),
      ),
    );
    render(QueryHarness, {
      props: {
        component: ChatThread as Component<object>,
        componentProps: {
          chatId: 'chat-thread-1',
          artistId: 'artist-1',
          composer: getInterviewComposer(user.id, 'chat-thread-1'),
        },
        client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
      },
    });
    expect(await screen.findByText('A streamed answer')).toBeTruthy();
    expect(screen.getByText('Question')).toBeTruthy();
  });

  it('a stuck reply recovers without a new event and enables Send again', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    let now = Date.now();
    let interval: (() => void) | undefined;
    const clock: ChatClock = {
      now: () => now,
      setInterval: (fn) => {
        interval = fn;
        return fn;
      },
      clearInterval: () => {
        interval = undefined;
      },
    };
    const user = makeUserProfile({ id: 'chat-recovery-user' });
    setAuth(
      { accessToken: 'a', refreshToken: 'r', expiresAt: 'later', contentCookieExpiresAt: 'later' },
      user,
    );
    const chat = makeChat({ id: 'chat-recovery', artist_id: 'artist-1', message_count: 2 });
    const question = makeChatMessage({
      id: 'user-recovery',
      chat_id: chat.id,
      position: 1,
      content: 'Why?',
      role: 'user',
    });
    const pending = makeChatMessage({
      id: 'artist-recovery',
      chat_id: chat.id,
      position: 2,
      content: '',
      role: 'artist',
      status: 'pending',
      finished_at: null,
    });
    server.use(
      http.get(`${BASE}/v1/studio/chats/${chat.id}/messages`, () =>
        HttpResponse.json({
          items: [pending, question],
          limit: 30,
          has_more: false,
          next_cursor: null,
        }),
      ),
    );
    const composer = getInterviewComposer(user.id, chat.id);
    composer.setText('Another question');
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(QueryHarness, {
      props: {
        component: ChatThreadRecoveryHarness as Component<object>,
        componentProps: { chatId: chat.id, artistId: chat.artist_id, chat, composer },
        client,
      },
    });
    expect(await screen.findByText('Why?')).toBeTruthy();
    const send = screen.getByRole('button', { name: 'Send question' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);

    let reads = 0;
    const sink = createChatEventSink({
      queryClient: client,
      streams: getChatStreams(user.id),
      clock,
      fetchMessage: async (id) => {
        reads += 1;
        if (reads === 1) throw new Error('temporary read failure');
        applyMessage(
          client,
          { ...pending, status: 'complete', content: 'Recovered reply', revision: 2 },
          'rest',
        );
        expect(id).toBe(pending.id);
      },
    });
    sink.start();
    sink.messageUpdated({
      chat_id: chat.id,
      message_id: pending.id,
      status: 'complete',
      revision: 2,
    });
    await waitFor(() => expect(reads).toBe(1));
    now += 5_000;
    vi.setSystemTime(now);
    interval?.();
    expect(await screen.findByText('Recovered reply')).toBeTruthy();
    await waitFor(() => expect(send.disabled).toBe(false));
    sink.dispose();
    view.unmount();
    client.clear();
  });

  it('earlier page fails inline and retries without unmounting the thread or composer', async () => {
    const user = makeUserProfile({ id: 'chat-earlier-error-user' });
    setAuth(
      { accessToken: 'a', refreshToken: 'r', expiresAt: 'later', contentCookieExpiresAt: 'later' },
      user,
    );
    const chat = makeChat({ id: 'chat-earlier-error', artist_id: 'artist-1', message_count: 2 });
    const newest = makeChatMessage({
      id: 'newest-error-test',
      chat_id: chat.id,
      position: 2,
      role: 'user',
      content: 'Newest question',
    });
    const older = makeChatMessage({
      id: 'older-error-test',
      chat_id: chat.id,
      position: 1,
      role: 'user',
      content: 'Older question',
    });
    let olderReads = 0;
    server.use(
      http.get(`${BASE}/v1/studio/chats/${chat.id}/messages`, ({ request }) => {
        if (new URL(request.url).searchParams.has('before')) {
          olderReads += 1;
          if (olderReads === 1) {
            return HttpResponse.json(
              { error: 'not_found', message: 'temporary failure', status_code: 404 },
              { status: 404 },
            );
          }
          return HttpResponse.json({
            items: [older],
            limit: 30,
            has_more: false,
            next_cursor: null,
          });
        }
        return HttpResponse.json({
          items: [newest],
          limit: 30,
          has_more: true,
          next_cursor: '2',
        });
      }),
    );
    const composer = getInterviewComposer(user.id, chat.id);
    composer.setText('Keep this draft');
    render(QueryHarness, {
      props: {
        component: ChatThreadRecoveryHarness as Component<object>,
        componentProps: { chatId: chat.id, artistId: chat.artist_id, chat, composer },
        client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
      },
    });

    expect(await screen.findByText('Newest question')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Show earlier messages' }));
    expect(await screen.findByText('Earlier messages could not load.')).toBeTruthy();
    expect(screen.getByText('Newest question')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Ask your artist something…' })).toHaveProperty(
      'value',
      'Keep this draft',
    );
    expect(olderReads).toBe(1);

    await fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Older question')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Ask your artist something…' })).toHaveProperty(
      'value',
      'Keep this draft',
    );
    expect(olderReads).toBe(2);
  });

  it('Show earlier keeps the first visible message in place', async () => {
    const user = makeUserProfile({ id: 'chat-scroll-anchor-user' });
    setAuth(
      { accessToken: 'a', refreshToken: 'r', expiresAt: 'later', contentCookieExpiresAt: 'later' },
      user,
    );
    const chat = makeChat({ id: 'chat-scroll-anchor', artist_id: 'artist-1' });
    const newest = makeChatMessage({
      id: 'newest-scroll-anchor',
      chat_id: chat.id,
      position: 2,
      role: 'user',
      content: 'Visible question',
    });
    const older = makeChatMessage({
      id: 'older-scroll-anchor',
      chat_id: chat.id,
      position: 1,
      role: 'user',
      content: 'Earlier question',
    });
    let scrollHeight = 1000;
    server.use(
      http.get(`${BASE}/v1/studio/chats/${chat.id}/messages`, ({ request }) => {
        if (new URL(request.url).searchParams.has('before')) {
          scrollHeight = 1400;
          return HttpResponse.json({
            items: [older],
            limit: 30,
            has_more: false,
            next_cursor: null,
          });
        }
        return HttpResponse.json({
          items: [newest],
          limit: 30,
          has_more: true,
          next_cursor: '2',
        });
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(QueryHarness, {
      props: {
        component: ChatThread as Component<object>,
        componentProps: {
          chatId: chat.id,
          artistId: chat.artist_id,
          composer: getInterviewComposer(user.id, chat.id),
        },
        client,
      },
    });
    expect(await screen.findByText('Visible question')).toBeTruthy();
    const scrollArea = screen.getByRole('log').parentElement as HTMLDivElement;
    Object.defineProperties(scrollArea, {
      scrollHeight: { configurable: true, get: () => scrollHeight },
      clientHeight: { configurable: true, value: 400 },
      scrollTop: { configurable: true, writable: true, value: 200 },
    });
    await fireEvent.scroll(scrollArea);
    await fireEvent.click(screen.getByRole('button', { name: 'Show earlier messages' }));

    expect(await screen.findByText('Earlier question')).toBeTruthy();
    await waitFor(() => expect(scrollArea.scrollTop).toBe(1400 - (1000 - 200)));
    client.clear();
  });

  it('a new reply while scrolled up shows the pill instead of jumping', async () => {
    const { client, pending, scrollArea, streams } = await mountPendingThread(
      'chat-thread-scrolled-up',
      'chat-thread-scrolled-up-user',
    );
    const grow = setScrollMetrics(scrollArea, 1000, 100);
    await fireEvent.scroll(scrollArea);
    grow();
    finishPendingReply(client, streams, pending);

    expect(await screen.findByRole('button', { name: 'New reply' })).toBeTruthy();
    expect(scrollArea.scrollTop).toBe(100);
    client.clear();
  });

  it('at the bottom the thread follows a new reply', async () => {
    const { client, pending, scrollArea, streams } = await mountPendingThread(
      'chat-thread-at-bottom',
      'chat-thread-at-bottom-user',
    );
    const grow = setScrollMetrics(scrollArea, 1000, 600);
    await fireEvent.scroll(scrollArea);
    grow();
    finishPendingReply(client, streams, pending);

    await waitFor(() => expect(scrollArea.scrollTop).toBe(1300));
    expect(screen.queryByRole('button', { name: 'New reply' })).toBeNull();
    client.clear();
  });

  it('the new reply pill scrolls down and hides', async () => {
    const { client, pending, scrollArea, streams } = await mountPendingThread(
      'chat-thread-pill-click',
      'chat-thread-pill-click-user',
    );
    const grow = setScrollMetrics(scrollArea, 1000, 100);
    await fireEvent.scroll(scrollArea);
    grow();
    finishPendingReply(client, streams, pending);
    await fireEvent.click(await screen.findByRole('button', { name: 'New reply' }));

    expect(scrollArea.scrollTop).toBe(1300);
    expect(screen.queryByRole('button', { name: 'New reply' })).toBeNull();
    client.clear();
  });

  it('announces each completed reply, clearing the live region between identical messages', async () => {
    const user = makeUserProfile({ id: 'chat-announcement-user' });
    setAuth(
      { accessToken: 'a', refreshToken: 'r', expiresAt: 'later', contentCookieExpiresAt: 'later' },
      user,
    );
    const question1 = makeChatMessage({
      id: 'user-one',
      chat_id: 'chat-announcement',
      position: 1,
      content: 'First?',
      role: 'user',
    });
    const artist1 = makeChatMessage({
      id: 'artist-one',
      chat_id: 'chat-announcement',
      position: 2,
      content: '',
      role: 'artist',
      status: 'pending',
    });
    const question2 = makeChatMessage({
      id: 'user-two',
      chat_id: 'chat-announcement',
      position: 3,
      content: 'Second?',
      role: 'user',
    });
    const artist2 = makeChatMessage({
      id: 'artist-two',
      chat_id: 'chat-announcement',
      position: 4,
      content: '',
      role: 'artist',
      status: 'pending',
    });
    server.use(
      http.get(`${BASE}/v1/studio/chats/chat-announcement/messages`, () =>
        HttpResponse.json({
          items: [artist2, question2, artist1, question1],
          limit: 30,
          has_more: false,
          next_cursor: null,
        }),
      ),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(QueryHarness, {
      props: {
        component: ChatThread as Component<object>,
        componentProps: {
          chatId: 'chat-announcement',
          artistId: 'artist-1',
          composer: getInterviewComposer(user.id, 'chat-announcement'),
        },
        client,
      },
    });
    expect(await screen.findByText('First?')).toBeTruthy();
    const status = screen.getByRole('status');
    const changes: Array<string | null> = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'characterData') changes.push(record.oldValue);
      }
    });
    observer.observe(status, { subtree: true, characterData: true, characterDataOldValue: true });
    applyMessage(
      client,
      { ...artist1, status: 'complete', content: 'First answer', revision: 2 },
      'rest',
    );
    await waitFor(() => expect(status.textContent).toBe('Your artist replied.'));
    applyMessage(
      client,
      { ...artist2, status: 'complete', content: 'Second answer', revision: 2 },
      'rest',
    );
    await waitFor(() => expect(changes).toContain(''));
    expect(status.textContent).toBe('Your artist replied.');
    observer.disconnect();
    expect(changes).toContain('Your artist replied.');
    expect(changes).toContain('');
    client.clear();
  });
});
