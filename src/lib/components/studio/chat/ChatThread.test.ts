import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/svelte';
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

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  clearAuth();
  clearAllChatStreamsForTesting();
  clearAllInterviewComposersForTesting();
});

describe('ChatThread', () => {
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
