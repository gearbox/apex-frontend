import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import { setAuth, clearAuth } from '$lib/stores/auth';
import { makeUserProfile } from '../../../../mocks/factories/user';
import { makeChatMemoryDraft, makeChatMessage } from '../../../../mocks/factories/chat';
import { makeMemory } from '../../../../mocks/factories/studio';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import {
  clearAllMemoryDraftFlowsForTesting,
  getMemoryDraftFlow,
} from '$lib/studio/chat/chatMemoryDraftFlows.svelte';
import ChatMemoryDraftSheet from './ChatMemoryDraftSheet.svelte';

const identity = { messageId: 'message-1', chatId: 'chat-1', artistId: 'artist-1' };

function mount(mode: 'draft' | 'write' = 'draft') {
  const user = makeUserProfile({ id: 'memory-sheet-user' });
  setAuth(
    { accessToken: 'a', refreshToken: 'r', expiresAt: 'later', contentCookieExpiresAt: 'later' },
    user,
  );
  const flow = getMemoryDraftFlow(user.id, identity);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(QueryHarness, {
    props: {
      component: ChatMemoryDraftSheet as Component<object>,
      componentProps: {
        flow,
        artistId: identity.artistId,
        mode,
        message: makeChatMessage({ id: identity.messageId, chat_id: identity.chatId }),
        onclose: () => undefined,
      },
      client,
    },
  });
  return { client, flow };
}

afterEach(() => {
  cleanup();
  clearAuth();
  clearAllMemoryDraftFlowsForTesting();
});

describe('ChatMemoryDraftSheet', () => {
  it('retries a lost request with the same idempotency key and saves with its draft link', async () => {
    const draft = makeChatMemoryDraft({
      id: 'draft-1',
      chat_id: identity.chatId,
      source_message_id: identity.messageId,
      status: 'complete',
      draft: { title: 'Draft title', body: 'Draft body', themes: ['home'], imagery: ['rain'] },
      revision: 2,
    });
    const keys: string[] = [];
    let attempts = 0;
    let savedBody: Record<string, unknown> | null = null;
    server.use(
      http.post(
        `${BASE}/v1/studio/chat-messages/${identity.messageId}/memory-draft`,
        ({ request }) => {
          keys.push(request.headers.get('Idempotency-Key') ?? '');
          attempts += 1;
          return attempts === 1
            ? HttpResponse.json(
                { error: 'server_error', message: 'Lost response', status_code: 500 },
                { status: 500 },
              )
            : HttpResponse.json(draft, { status: 202 });
        },
      ),
      http.post(`${BASE}/v1/studio/artists/${identity.artistId}/memories`, async ({ request }) => {
        savedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(makeMemory({ artist_id: identity.artistId, origin: 'chat' }), {
          status: 201,
        });
      }),
    );

    const { client } = mount();
    await screen.findByRole('alert');
    await fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByLabelText('What happened?');
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);

    await fireEvent.click(screen.getByText('More'));
    await fireEvent.input(screen.getByLabelText('Title'), { target: { value: 'My title' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save memory' }));
    await waitFor(() =>
      expect(savedBody).toMatchObject({ title: 'My title', from_draft_id: draft.id }),
    );
    expect(savedBody).not.toBeNull();
    client.clear();
  });

  it('writes the supplied message without requesting a server draft or sending a draft link', async () => {
    let draftRequests = 0;
    let savedBody: Record<string, unknown> | null = null;
    server.use(
      http.post(`${BASE}/v1/studio/chat-messages/${identity.messageId}/memory-draft`, () => {
        draftRequests += 1;
        return HttpResponse.json({}, { status: 202 });
      }),
      http.post(`${BASE}/v1/studio/artists/${identity.artistId}/memories`, async ({ request }) => {
        savedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(makeMemory({ artist_id: identity.artistId }), { status: 201 });
      }),
    );

    const { client } = mount('write');
    expect(((await screen.findByLabelText('What happened?')) as HTMLTextAreaElement).value).toBe(
      'What do you remember?',
    );
    await fireEvent.click(screen.getByRole('button', { name: 'Save memory' }));
    await waitFor(() => expect(savedBody).not.toBeNull());
    expect(draftRequests).toBe(0);
    expect(savedBody).not.toHaveProperty('from_draft_id');
    expect(savedBody).toMatchObject({ body: 'What do you remember?' });
    client.clear();
  });
});
