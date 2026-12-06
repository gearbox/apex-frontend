import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import { setAuth, clearAuth } from '$lib/stores/auth';
import { makeUserProfile } from '../../../../mocks/factories/user';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { clearAllInterviewComposersForTesting } from '$lib/studio/chat/interviewComposer.svelte';
import ChatComposerBox from './ChatComposerBox.svelte';

const pageState = vi.hoisted(() => ({
  page: {
    params: { id: 'artist-1', chatId: undefined as string | undefined },
    route: { id: '/app/artists/[id]/interview/new' },
    url: new URL('http://localhost/app/artists/artist-1/interview/new'),
  },
}));

vi.mock('$app/stores', () => ({
  page: {
    subscribe: (callback: (value: typeof pageState.page) => void) => {
      callback(pageState.page);
      return () => {};
    },
  },
}));

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

function renderComposer() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(QueryHarness, {
    props: {
      component: ChatComposerBox as Component<object>,
      componentProps: { artistId: 'artist-1', chatId: null, chat: undefined, messages: [] },
      client,
    },
  });
  return client;
}

afterEach(() => {
  cleanup();
  clearAuth();
  clearAllInterviewComposersForTesting();
});

describe('ChatComposerBox', () => {
  it('does not count trailing whitespace against the normalized message limit', async () => {
    setAuth(
      { accessToken: 'a', refreshToken: 'r', expiresAt: 'later', contentCookieExpiresAt: 'later' },
      makeUserProfile({ id: 'chat-composer-user' }),
    );
    renderComposer();
    const input = screen.getByRole('textbox', { name: 'Ask your artist something…' });
    await fireEvent.input(input, { target: { value: `  Ask this  ${' '.repeat(500)}` } });
    expect(screen.getByRole('button', { name: 'Send question' }).hasAttribute('disabled')).toBe(
      false,
    );
  });

  it('sends normalized content and shows the counter after 3,600 code points', async () => {
    setAuth(
      { accessToken: 'a', refreshToken: 'r', expiresAt: 'later', contentCookieExpiresAt: 'later' },
      makeUserProfile({ id: 'chat-composer-send-user' }),
    );
    let posted: unknown;
    server.use(
      http.post(`${BASE}/v1/studio/chats/:chat_id/messages`, async ({ params, request }) => {
        const chatId = String(params.chat_id);
        posted = await request.json();
        return HttpResponse.json(
          {
            user_message: {
              id: 'u-1',
              chat_id: chatId,
              position: 1,
              role: 'user',
              status: 'complete',
              content: 'Ask the first question',
              truncated: false,
              memory_ids_used: [],
              error_code: null,
              revision: 1,
              created_at: new Date().toISOString(),
              finished_at: new Date().toISOString(),
            },
            artist_message: {
              id: 'a-1',
              chat_id: chatId,
              position: 2,
              role: 'artist',
              status: 'pending',
              content: '',
              truncated: false,
              memory_ids_used: [],
              error_code: null,
              revision: 1,
              created_at: new Date().toISOString(),
              finished_at: null,
            },
          },
          { status: 202 },
        );
      }),
    );
    renderComposer();
    const input = screen.getByRole('textbox', { name: 'Ask your artist something…' });
    await fireEvent.input(input, { target: { value: `${'🙂'.repeat(3601)}   ` } });
    expect(screen.getByText('3601 / 4000')).toBeTruthy();
    await fireEvent.input(input, { target: { value: '  Ask the first question  ' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Send question' }));
    await waitFor(() =>
      expect(posted).toEqual({
        client_message_id: expect.any(String),
        content: 'Ask the first question',
      }),
    );
  });
});
