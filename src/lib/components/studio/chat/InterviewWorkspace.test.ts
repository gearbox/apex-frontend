import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import { setAuth, clearAuth } from '$lib/stores/auth';
import { get } from 'svelte/store';
import { makeUserProfile } from '../../../../mocks/factories/user';
import { makeArtist } from '../../../../mocks/factories/studio';
import { makeChat, makeChatMemoryDraft, makeChatMessage } from '../../../../mocks/factories/chat';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { clearAllInterviewComposersForTesting } from '$lib/studio/chat/interviewComposer.svelte';
import { clearAllChatStreamsForTesting, getChatStreams } from '$lib/studio/chat/chatStreams.svelte';
import {
  clearAllMemoryDraftFlowsForTesting,
  getMemoryDraftFlow,
} from '$lib/studio/chat/chatMemoryDraftFlows.svelte';
import { clearToasts, toasts } from '$lib/stores/toasts';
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

vi.mock('$app/navigation', () => ({ goto: vi.fn(), replaceState: vi.fn() }));

function setPageChatId(chatId: string, memoryDraftId?: string): void {
  const url = new URL(`http://localhost/app/artists/artist-workspace/interview/${chatId}`);
  if (memoryDraftId) url.searchParams.set('memory_draft', memoryDraftId);
  const nextPage = {
    ...pageState.page,
    params: { ...pageState.page.params, chatId },
    route: { id: '/app/artists/[id]/interview/[chatId]' },
    url,
  };
  pageState.page = nextPage;
  for (const subscriber of pageState.subscribers) subscriber(nextPage);
}

afterEach(() => {
  cleanup();
  clearAuth();
  clearAllInterviewComposersForTesting();
  clearAllChatStreamsForTesting();
  clearAllMemoryDraftFlowsForTesting();
  clearToasts();
});

function mountDeepLink(
  user: ReturnType<typeof makeUserProfile>,
  chat: ReturnType<typeof makeChat>,
  messages: ReturnType<typeof makeChatMessage>[],
  drafts: ReturnType<typeof makeChatMemoryDraft>[],
  draftReadFailure?: { error: string; message: string; status_code: number },
): void {
  setAuth(
    { accessToken: 'a', refreshToken: 'r', expiresAt: 'later', contentCookieExpiresAt: 'later' },
    user,
  );
  server.use(
    http.get(`${BASE}/v1/studio/artists/${chat.artist_id}`, () =>
      HttpResponse.json(makeArtist({ id: chat.artist_id, name: 'Mira Vale' })),
    ),
    http.get(`${BASE}/v1/studio/artists/${chat.artist_id}/chats`, () =>
      HttpResponse.json({ items: [chat], limit: 30, has_more: false, next_cursor: null }),
    ),
    http.get(`${BASE}/v1/studio/chats/${chat.id}`, () => HttpResponse.json(chat)),
    http.get(`${BASE}/v1/studio/chats/${chat.id}/messages`, () =>
      HttpResponse.json({ items: messages, limit: 30, has_more: false, next_cursor: null }),
    ),
    http.get(`${BASE}/v1/studio/memory-drafts/:draftId`, ({ params }) => {
      if (draftReadFailure) {
        return HttpResponse.json(draftReadFailure, { status: draftReadFailure.status_code });
      }
      const draft = drafts.find((item) => item.id === params.draftId);
      return draft ? HttpResponse.json(draft) : HttpResponse.json({}, { status: 404 });
    }),
  );
  render(QueryHarness, {
    props: {
      component: InterviewWorkspace as Component<object>,
      componentProps: { artistId: chat.artist_id, chatId: chat.id },
      client: new QueryClient({
        defaultOptions: { queries: { retry: false, retryDelay: 1 }, mutations: { retry: false } },
      }),
    },
  });
}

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

  it('deep link to a finished draft announces nothing', async () => {
    const user = makeUserProfile({ id: 'workspace-memory-link-user' });
    const chat = makeChat({ id: 'workspace-memory-link-chat', artist_id: 'artist-workspace' });
    const source = makeChatMessage({
      id: 'workspace-memory-link-message',
      chat_id: chat.id,
      content: 'A complete reply',
    });
    const draft = makeChatMemoryDraft({
      id: 'workspace-memory-link-draft',
      chat_id: chat.id,
      source_message_id: source.id,
      status: 'complete',
      draft: { title: 'A memory', body: 'A remembered day', themes: [], imagery: [] },
    });
    setPageChatId(chat.id, draft.id);
    mountDeepLink(user, chat, [source], [draft]);

    expect(await screen.findByLabelText('What happened?')).toBeTruthy();
    expect(get(toasts)).toHaveLength(0);
  });

  it('a 503 while opening a deep link shows the load-error toast, not unavailable', async () => {
    const user = makeUserProfile({ id: 'workspace-memory-link-error-user' });
    const chat = makeChat({
      id: 'workspace-memory-link-error-chat',
      artist_id: 'artist-workspace',
    });
    const draftId = 'workspace-memory-link-error-draft';
    setPageChatId(chat.id, draftId);
    mountDeepLink(user, chat, [], [], {
      error: 'server_error',
      message: 'Draft service down',
      status_code: 503,
    });

    await waitFor(() => expect(get(toasts)).toHaveLength(1), { timeout: 5000 });
    expect(get(toasts)[0]).toMatchObject({
      type: 'error',
      message: "Couldn't load the draft. Try again.",
    });
    expect(get(toasts)[0]?.message).not.toBe('This draft is no longer available.');
  });

  it('deep link to a saved flow keeps it saved', async () => {
    const user = makeUserProfile({ id: 'workspace-saved-link-user' });
    const chat = makeChat({ id: 'workspace-saved-link-chat', artist_id: 'artist-workspace' });
    const source = makeChatMessage({
      id: 'workspace-saved-link-message',
      chat_id: chat.id,
      content: 'A complete reply',
    });
    const draft = makeChatMemoryDraft({
      id: 'workspace-saved-link-draft',
      chat_id: chat.id,
      source_message_id: source.id,
      status: 'complete',
      draft: { title: 'A memory', body: 'A remembered day', themes: [], imagery: [] },
    });
    const flow = getMemoryDraftFlow(user.id, {
      messageId: source.id,
      chatId: chat.id,
      artistId: chat.artist_id,
    });
    flow.adoptDraft(draft);
    flow.phase = 'saved';
    setPageChatId(chat.id, draft.id);
    mountDeepLink(user, chat, [source], [draft]);

    expect(await screen.findByText('Memory saved')).toBeTruthy();
    expect(flow.phase).toBe('saved');
  });

  it('deep link to a superseded draft keeps the current attempt', async () => {
    const user = makeUserProfile({ id: 'workspace-superseded-link-user' });
    const chat = makeChat({ id: 'workspace-superseded-link-chat', artist_id: 'artist-workspace' });
    const source = makeChatMessage({
      id: 'workspace-superseded-link-message',
      chat_id: chat.id,
      content: 'A complete reply',
    });
    const oldDraft = makeChatMemoryDraft({
      id: 'workspace-old-draft',
      chat_id: chat.id,
      source_message_id: source.id,
      status: 'complete',
      draft: { title: 'Old draft', body: 'Old body', themes: [], imagery: [] },
    });
    const currentDraft = makeChatMemoryDraft({
      id: 'workspace-current-draft',
      chat_id: chat.id,
      source_message_id: source.id,
      status: 'complete',
      draft: { title: 'Current draft', body: 'Current body', themes: [], imagery: [] },
    });
    const flow = getMemoryDraftFlow(user.id, {
      messageId: source.id,
      chatId: chat.id,
      artistId: chat.artist_id,
    });
    flow.adoptDraft(currentDraft);
    flow.form!.setBody('Edited current attempt');
    setPageChatId(chat.id, oldDraft.id);
    mountDeepLink(user, chat, [source], [oldDraft, currentDraft]);

    expect(((await screen.findByLabelText('What happened?')) as HTMLTextAreaElement).value).toBe(
      'Edited current attempt',
    );
    expect(flow.draftId).toBe(currentDraft.id);
  });
});
