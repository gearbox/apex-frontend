import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import { setAuth, clearAuth } from '$lib/stores/auth';
import { makeUserProfile } from '../../../../mocks/factories/user';
import { makeChatMessage } from '../../../../mocks/factories/chat';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { getChatStreams, clearAllChatStreamsForTesting } from '$lib/studio/chat/chatStreams.svelte';
import {
  getInterviewComposer,
  clearAllInterviewComposersForTesting,
} from '$lib/studio/chat/interviewComposer.svelte';
import ChatThread from './ChatThread.svelte';

afterEach(() => {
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
});
