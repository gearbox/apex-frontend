import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import { setAuth, clearAuth } from '$lib/stores/auth';
import { makeUserProfile } from '../../../../mocks/factories/user';
import { makeArtist } from '../../../../mocks/factories/studio';
import { makeChat, makeChatMessage } from '../../../../mocks/factories/chat';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { clearAllInterviewComposersForTesting } from '$lib/studio/chat/interviewComposer.svelte';
import { clearAllChatStreamsForTesting, getChatStreams } from '$lib/studio/chat/chatStreams.svelte';
import InterviewWorkspace from './InterviewWorkspace.svelte';
import InterviewChatPage from '../../../../routes/(app)/(workspace)/app/artists/[id]/interview/[chatId]/+page.svelte';

const pageState = vi.hoisted(() => {
  const page = {
    params: { id: 'artist-workspace', chatId: undefined as string | undefined },
    route: { id: '/app/artists/[id]/interview/new' },
    url: new URL('http://localhost/app/artists/artist-workspace/interview/new'),
  };
  return { page, subscribers: new Set<(value: typeof page) => void>() };
});

vi.mock('$app/stores', () => ({
  page: {
    subscribe: (callback: (value: typeof pageState.page) => void) => {
      pageState.subscribers.add(callback);
      callback(pageState.page);
      return () => pageState.subscribers.delete(callback);
    },
  },
}));

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

function setPageChatId(chatId: string): void {
  const nextPage = {
    ...pageState.page,
    params: { ...pageState.page.params, chatId },
    route: { id: '/app/artists/[id]/interview/[chatId]' },
    url: new URL(`http://localhost/app/artists/artist-workspace/interview/${chatId}`),
  };
  pageState.page = nextPage;
  for (const subscriber of pageState.subscribers) subscriber(nextPage);
}

afterEach(() => {
  cleanup();
  clearAuth();
  clearAllInterviewComposersForTesting();
  clearAllChatStreamsForTesting();
});

describe('InterviewWorkspace', () => {
  it('has one page heading and keeps the privacy and price notes visible for a new chat', async () => {
    setAuth(
      { accessToken: 'a', refreshToken: 'r', expiresAt: 'later', contentCookieExpiresAt: 'later' },
      makeUserProfile({ id: 'interview-workspace-user' }),
    );
    server.use(
      http.get(`${BASE}/v1/studio/artists/artist-workspace`, () =>
        HttpResponse.json(makeArtist({ id: 'artist-workspace', name: 'Mira Vale' })),
      ),
    );
    render(QueryHarness, {
      props: {
        component: InterviewWorkspace as Component<object>,
        componentProps: { artistId: 'artist-workspace', chatId: null },
        client: new QueryClient({
          defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
        }),
      },
    });

    expect(await screen.findByRole('heading', { level: 1, name: 'New interview' })).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText(/Nothing else leaves Vex\.pics\./)).toBeTruthy();
    expect(
      screen.getByText('Each reply uses your tokens. Refunded in full if it fails.'),
    ).toBeTruthy();
  });

  it('on mobile the chat actions are a menu', async () => {
    setAuth(
      { accessToken: 'a', refreshToken: 'r', expiresAt: 'later', contentCookieExpiresAt: 'later' },
      makeUserProfile({ id: 'interview-workspace-menu-user' }),
    );
    const chat = makeChat({
      id: 'workspace-menu-chat',
      artist_id: 'artist-workspace',
      title: 'A long interview title',
    });
    server.use(
      http.get(`${BASE}/v1/studio/artists/artist-workspace`, () =>
        HttpResponse.json(makeArtist({ id: 'artist-workspace', name: 'Mira Vale' })),
      ),
      http.get(`${BASE}/v1/studio/artists/artist-workspace/chats`, () =>
        HttpResponse.json({ items: [chat], limit: 30, has_more: false, next_cursor: null }),
      ),
      http.get(`${BASE}/v1/studio/chats/${chat.id}`, () => HttpResponse.json(chat)),
      http.get(`${BASE}/v1/studio/chats/${chat.id}/messages`, () =>
        HttpResponse.json({ items: [], limit: 30, has_more: false, next_cursor: null }),
      ),
    );
    render(QueryHarness, {
      props: {
        component: InterviewWorkspace as Component<object>,
        componentProps: { artistId: 'artist-workspace', chatId: chat.id },
        client: new QueryClient({
          defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
        }),
      },
    });

    const moreButtons = await screen.findAllByRole('button', { name: 'More' });
    await fireEvent.click(moreButtons[0]!);
    expect(screen.getByRole('menuitem', { name: 'Rename' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeTruthy();
  });

  it('switching chats remounts and clears the previous thread state', async () => {
    const user = makeUserProfile({ id: 'interview-workspace-identity-user' });
    setAuth(
      { accessToken: 'a', refreshToken: 'r', expiresAt: 'later', contentCookieExpiresAt: 'later' },
      user,
    );
    const chatA = makeChat({ id: 'workspace-chat-a', artist_id: 'artist-workspace' });
    const chatB = makeChat({ id: 'workspace-chat-b', artist_id: 'artist-workspace' });
    const questionA = makeChatMessage({
      id: 'workspace-question-a',
      chat_id: chatA.id,
      position: 1,
      role: 'user',
      content: 'Chat A question',
    });
    const replyA = makeChatMessage({
      id: 'workspace-reply-a',
      chat_id: chatA.id,
      position: 2,
      role: 'artist',
      status: 'pending',
      content: '',
      finished_at: null,
    });
    const questionB = makeChatMessage({
      id: 'workspace-question-b',
      chat_id: chatB.id,
      position: 1,
      role: 'user',
      content: 'Chat B question',
    });
    const replyB = makeChatMessage({
      id: 'workspace-reply-b',
      chat_id: chatB.id,
      position: 2,
      role: 'artist',
      content: 'Chat B reply',
    });
    server.use(
      http.get(`${BASE}/v1/studio/artists/artist-workspace`, () =>
        HttpResponse.json(makeArtist({ id: 'artist-workspace', name: 'Mira Vale' })),
      ),
      http.get(`${BASE}/v1/studio/artists/artist-workspace/chats`, () =>
        HttpResponse.json({ items: [chatA, chatB], limit: 30, has_more: false, next_cursor: null }),
      ),
      http.get(`${BASE}/v1/studio/chats/${chatA.id}`, () => HttpResponse.json(chatA)),
      http.get(`${BASE}/v1/studio/chats/${chatB.id}`, () => HttpResponse.json(chatB)),
      http.get(`${BASE}/v1/studio/chats/${chatA.id}/messages`, () =>
        HttpResponse.json({
          items: [replyA, questionA],
          limit: 30,
          has_more: false,
          next_cursor: null,
        }),
      ),
      http.get(`${BASE}/v1/studio/chats/${chatB.id}/messages`, () =>
        HttpResponse.json({
          items: [replyB, questionB],
          limit: 30,
          has_more: false,
          next_cursor: null,
        }),
      ),
    );
    getChatStreams(user.id).delta({
      chat_id: chatA.id,
      message_id: replyA.id,
      seq: 1,
      text: 'A private stream entry',
    });
    setPageChatId(chatA.id);
    render(QueryHarness, {
      props: {
        component: InterviewChatPage as Component<object>,
        componentProps: {},
        client: new QueryClient({
          defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
        }),
      },
    });

    expect(await screen.findByText('A private stream entry')).toBeTruthy();
    await fireEvent.input(screen.getByRole('textbox', { name: 'Ask your artist something…' }), {
      target: { value: 'A private draft' },
    });
    const oldScrollArea = screen.getByRole('log').parentElement as HTMLDivElement;
    Object.defineProperties(oldScrollArea, {
      scrollHeight: { configurable: true, get: () => 1000 },
      clientHeight: { configurable: true, value: 400 },
      scrollTop: { configurable: true, writable: true, value: 250 },
    });
    await fireEvent.scroll(oldScrollArea);

    setPageChatId(chatB.id);
    expect(await screen.findByText('Chat B reply')).toBeTruthy();
    expect(screen.queryByText('A private stream entry')).toBeNull();
    expect(screen.queryByText('Chat A question')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Ask your artist something…' })).toHaveProperty(
      'value',
      '',
    );
    expect((screen.getByRole('log').parentElement as HTMLDivElement).scrollTop).toBe(0);
  });
});
