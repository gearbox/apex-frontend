import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { delay, http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import { setAuth, clearAuth } from '$lib/stores/auth';
import { get } from 'svelte/store';
import { makeUserProfile } from '../../../../mocks/factories/user';
import { makeChatMemoryDraft, makeChatMessage } from '../../../../mocks/factories/chat';
import { makeMemory } from '../../../../mocks/factories/studio';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { studioKeys } from '$lib/queries/studio';
import {
  clearAllMemoryDraftFlowsForTesting,
  getMemoryDraftFlow,
  routeDraftFrame,
} from '$lib/studio/chat/chatMemoryDraftFlows.svelte';
import { clearToasts, toasts } from '$lib/stores/toasts';
import ChatMemoryDraftSheet from './ChatMemoryDraftSheet.svelte';

const identity = { messageId: 'message-1', chatId: 'chat-1', artistId: 'artist-1' };

function login() {
  const user = makeUserProfile({ id: 'memory-sheet-user' });
  setAuth(
    { accessToken: 'a', refreshToken: 'r', expiresAt: 'later', contentCookieExpiresAt: 'later' },
    user,
  );
  return user;
}

function client() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return client;
}

function mountOnClient(client: QueryClient, mode: 'draft' | 'write' = 'draft') {
  const user = login();
  const flow = getMemoryDraftFlow(user.id, identity);
  const view = render(QueryHarness, {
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
  return { client, flow, user, view };
}

function mount(mode: 'draft' | 'write' = 'draft') {
  return mountOnClient(client(), mode);
}

function draftRoutes(
  onSave?: (body: Record<string, unknown>) => void,
  saveDelayMs = 0,
  onRequest?: (key: string) => ReturnType<typeof makeChatMemoryDraft>,
) {
  const draft = makeChatMemoryDraft({
    id: 'draft-1',
    chat_id: identity.chatId,
    source_message_id: identity.messageId,
    status: 'complete',
    draft: { title: 'Draft title', body: 'Draft body', themes: ['home'], imagery: ['rain'] },
    revision: 2,
  });
  server.use(
    http.post(`${BASE}/v1/studio/chat-messages/${identity.messageId}/memory-draft`, ({ request }) =>
      HttpResponse.json(onRequest?.(request.headers.get('Idempotency-Key') ?? '') ?? draft, {
        status: 202,
      }),
    ),
    http.get(`${BASE}/v1/studio/memory-drafts/:draftId`, ({ params }) =>
      HttpResponse.json(
        params.draftId === draft.id
          ? draft
          : makeChatMemoryDraft({ id: String(params.draftId), status: 'pending' }),
      ),
    ),
    http.post(`${BASE}/v1/studio/artists/${identity.artistId}/memories`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      onSave?.(body);
      if (saveDelayMs) await delay(saveDelayMs);
      return HttpResponse.json(makeMemory({ artist_id: identity.artistId, origin: 'chat' }), {
        status: 201,
      });
    }),
  );
  return draft;
}

afterEach(() => {
  cleanup();
  clearAuth();
  clearToasts();
  clearAllMemoryDraftFlowsForTesting();
});

describe('ChatMemoryDraftSheet', () => {
  it('T1: offers a GET-only retry when reading a drafting result fails', async () => {
    const user = login();
    const draft = makeChatMemoryDraft({
      id: 'draft-read-retry',
      chat_id: identity.chatId,
      source_message_id: identity.messageId,
      status: 'complete',
      revision: 2,
      draft: { title: 'Draft title', body: 'Draft body', themes: [], imagery: [] },
    });
    let getOk = false;
    let posts = 0;
    server.use(
      http.get(`${BASE}/v1/studio/memory-drafts/${draft.id}`, () =>
        getOk
          ? HttpResponse.json(draft)
          : HttpResponse.json(
              { error: 'server_error', message: 'down', status_code: 503 },
              { status: 503 },
            ),
      ),
      http.post(`${BASE}/v1/studio/chat-messages/${identity.messageId}/memory-draft`, () => {
        posts += 1;
        return HttpResponse.json(draft, { status: 202 });
      }),
    );
    const flow = getMemoryDraftFlow(user.id, identity);
    flow.draftId = draft.id;
    flow.phase = 'drafting';
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retryDelay: 1 }, mutations: { retry: false } },
    });
    const mounted = mountOnClient(queryClient);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain("Couldn't load the draft. Try again.");
    expect(
      screen
        .getAllByRole('status')
        .some((status) => status.textContent?.includes('Drafting the memory')),
    ).toBe(true);
    getOk = true;
    await fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByLabelText('What happened?')).toBeTruthy();
    expect(posts).toBe(0);
    mounted.client.clear();
  });

  it('shows the read-error notice in the form branch with the load-error copy', async () => {
    const draft = makeChatMemoryDraft({
      id: 'draft-form-read-error',
      chat_id: identity.chatId,
      source_message_id: identity.messageId,
      status: 'complete',
      revision: 2,
      draft: { title: 'Draft title', body: 'Draft body', themes: [], imagery: [] },
    });
    let reads = 0;
    server.use(
      http.get(`${BASE}/v1/studio/memory-drafts/${draft.id}`, () => {
        reads += 1;
        return reads === 1
          ? HttpResponse.json(draft)
          : HttpResponse.json(
              { error: 'server_error', message: 'down', status_code: 503 },
              { status: 503 },
            );
      }),
    );
    const flow = getMemoryDraftFlow('memory-sheet-user', identity);
    flow.adoptDraft(draft);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retryDelay: 1 }, mutations: { retry: false } },
    });
    const mounted = mountOnClient(queryClient);
    await screen.findByLabelText('What happened?');
    await waitFor(() =>
      expect(mounted.client.getQueryData(studioKeys.memoryDraft(draft.id))).toEqual(draft),
    );

    await mounted.client.invalidateQueries({ queryKey: studioKeys.memoryDraft(draft.id) });
    expect(reads).toBeGreaterThan(1);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain("Couldn't load the draft. Try again.");
    expect(alert.textContent).not.toContain("Couldn't start the draft. Try again.");
    mounted.client.clear();
  });

  it('shows the price note under Draft again', async () => {
    const failed = makeChatMemoryDraft({
      id: 'draft-failed-price-note',
      chat_id: identity.chatId,
      source_message_id: identity.messageId,
      status: 'failed',
      error_code: 'memory_draft_invalid',
    });
    server.use(
      http.get(`${BASE}/v1/studio/memory-drafts/${failed.id}`, () => HttpResponse.json(failed)),
    );
    const flow = getMemoryDraftFlow('memory-sheet-user', identity);
    flow.draftId = failed.id;
    flow.phase = 'failed';
    const mounted = mount();

    const retry = await screen.findByRole('button', { name: 'Draft again' });
    expect(retry.parentElement?.textContent).toContain(
      'Drafted by AI. Uses your tokens; refunded if it fails.',
    );
    mounted.client.clear();
  });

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

  it('reopening a completed, edited draft through the deep link shows the edits', async () => {
    const draft = draftRoutes();
    const qc = client();
    const first = mountOnClient(qc);
    await screen.findByLabelText('What happened?');
    await fireEvent.input(screen.getByLabelText('What happened?'), {
      target: { value: 'Edited body' },
    });
    first.view.unmount();
    first.flow.adoptDraft(draft);
    mountOnClient(qc);
    expect(((await screen.findByLabelText('What happened?')) as HTMLTextAreaElement).value).toBe(
      'Edited body',
    );
    qc.clear();
  });

  it('a manual-mode visit keeps from_draft_id on the AI save', async () => {
    let saved: Record<string, unknown> | null = null;
    const draft = draftRoutes((body) => (saved = body));
    const qc = client();
    const ai = mountOnClient(qc, 'draft');
    await screen.findByLabelText('What happened?');
    ai.view.unmount();
    const manual = mountOnClient(qc, 'write');
    await screen.findByLabelText('What happened?');
    manual.view.unmount();
    const resumed = mountOnClient(qc, 'draft');
    await screen.findByLabelText('What happened?');
    await fireEvent.click(screen.getByRole('button', { name: 'Save memory' }));
    await waitFor(() => expect(saved).not.toBeNull());
    expect(saved).toMatchObject({ from_draft_id: draft.id });
    resumed.view.unmount();
    qc.clear();
  });

  it('a save that resolves after the sheet closed settles the flow to saved', async () => {
    let saves = 0;
    draftRoutes(() => (saves += 1), 200);
    const qc = client();
    const first = mountOnClient(qc);
    await screen.findByLabelText('What happened?');
    await fireEvent.click(screen.getByRole('button', { name: 'Save memory' }));
    await waitFor(() => expect(saves).toBe(1));
    first.view.unmount();
    await waitFor(() => expect(first.flow.phase).toBe('saved'));
    const reopened = mountOnClient(qc);
    expect(await screen.findByText('Memory saved')).toBeTruthy();
    reopened.view.unmount();
    qc.clear();
  });

  it('the AI form stays on screen, read-only, while its save is in flight', async () => {
    let saves = 0;
    draftRoutes(() => (saves += 1), 250);
    const qc = client();
    const mounted = mountOnClient(qc);
    await screen.findByLabelText('What happened?');
    await fireEvent.click(screen.getByRole('button', { name: 'Save memory' }));
    await waitFor(() => expect(saves).toBe(1));
    expect(screen.queryByText("Couldn't start the draft. Try again.")).toBeNull();
    expect(screen.getByLabelText('What happened?')).toHaveProperty('readOnly', true);
    await waitFor(() => expect(mounted.flow.phase).toBe('saved'));
    qc.clear();
  });

  it('saving a manual memory does not mark the AI draft as saved', async () => {
    let manualSaves = 0;
    draftRoutes(() => (manualSaves += 1));
    const qc = client();
    const manual = mountOnClient(qc, 'write');
    await screen.findByLabelText('What happened?');
    await fireEvent.click(screen.getByRole('button', { name: 'Save memory' }));
    await waitFor(() => expect(manualSaves).toBe(1));
    expect(manual.flow.manualPhase).toBe('idle');
    expect(manual.flow.phase).not.toBe('saved');
    qc.clear();
  });

  it('uses a new key after a failed draft', async () => {
    const keys: string[] = [];
    const failed = makeChatMemoryDraft({
      id: 'draft-failed',
      chat_id: identity.chatId,
      source_message_id: identity.messageId,
      status: 'failed',
      error_code: 'memory_draft_invalid',
    });
    const completed = makeChatMemoryDraft({
      id: 'draft-next',
      chat_id: identity.chatId,
      source_message_id: identity.messageId,
      status: 'complete',
      draft: { title: 'Draft title', body: 'Draft body', themes: [], imagery: [] },
    });
    server.use(
      http.post(
        `${BASE}/v1/studio/chat-messages/${identity.messageId}/memory-draft`,
        ({ request }) => {
          keys.push(request.headers.get('Idempotency-Key') ?? '');
          return HttpResponse.json(keys.length === 1 ? failed : completed, { status: 202 });
        },
      ),
      http.get(`${BASE}/v1/studio/memory-drafts/:draftId`, ({ params }) =>
        HttpResponse.json(String(params.draftId) === failed.id ? failed : completed),
      ),
    );
    const qc = client();
    mountOnClient(qc);
    await screen.findByRole('button', { name: 'Draft again' });
    await fireEvent.click(screen.getByRole('button', { name: 'Draft again' }));
    await screen.findByLabelText('What happened?');
    expect(keys).toHaveLength(2);
    expect(keys[0]).not.toBe(keys[1]);
    qc.clear();
  });

  it('shows the in-progress copy while waiting', async () => {
    const draft = makeChatMemoryDraft({
      id: 'draft-in-progress',
      chat_id: identity.chatId,
      source_message_id: identity.messageId,
      status: 'pending',
    });
    server.use(
      http.post(`${BASE}/v1/studio/chat-messages/${identity.messageId}/memory-draft`, () =>
        HttpResponse.json(
          { error: 'memory_draft_in_progress', message: 'In progress', status_code: 409 },
          { status: 409 },
        ),
      ),
      http.get(`${BASE}/v1/studio/memory-drafts/${draft.id}`, () => HttpResponse.json(draft)),
    );
    const qc = client();
    const mounted = mountOnClient(qc);
    expect(
      (await screen.findAllByText('A draft of this message is already being written.')).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByText("You can close this. You'll be told when the draft is ready."),
    ).toBeTruthy();
    expect(routeDraftFrame(mounted.user.id, identity.messageId, draft.id)).toBe(true);
    await waitFor(() => expect(mounted.flow.phase).toBe('drafting'));
    qc.clear();
  });

  it('keeps edits across close and reopen', async () => {
    draftRoutes();
    const qc = client();
    const first = mountOnClient(qc);
    await screen.findByLabelText('What happened?');
    await fireEvent.input(screen.getByLabelText('What happened?'), {
      target: { value: 'An edit to keep' },
    });
    first.view.unmount();
    mountOnClient(qc);
    expect(((await screen.findByLabelText('What happened?')) as HTMLTextAreaElement).value).toBe(
      'An edit to keep',
    );
    qc.clear();
  });

  it('offers saving without the link on a draft-link error', async () => {
    let savedBody: Record<string, unknown> | null = null;
    let attempts = 0;
    draftRoutes();
    server.use(
      http.post(`${BASE}/v1/studio/artists/${identity.artistId}/memories`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        attempts += 1;
        if (attempts === 1)
          return HttpResponse.json(
            {
              error: 'document_invalid',
              message: 'Draft link is no longer available',
              status_code: 422,
              detail: { issues: [{ path: 'from_draft_id', code: 'draft_not_found' }] },
            },
            { status: 422 },
          );
        savedBody = body;
        return HttpResponse.json(makeMemory({ artist_id: identity.artistId }), { status: 201 });
      }),
    );
    const qc = client();
    mountOnClient(qc);
    await screen.findByLabelText('What happened?');
    await fireEvent.click(screen.getByRole('button', { name: 'Save memory' }));
    await screen.findByRole('button', { name: 'Save without the link' });
    await fireEvent.click(screen.getByRole('button', { name: 'Save without the link' }));
    await waitFor(() => expect(savedBody).not.toBeNull());
    expect(savedBody).not.toHaveProperty('from_draft_id');
    expect(savedBody).toMatchObject({ body: 'Draft body' });
    qc.clear();
  });

  it('a request resolving after close records the draft and does not toast drafting', async () => {
    const draft = makeChatMemoryDraft({
      id: 'draft-late',
      chat_id: identity.chatId,
      source_message_id: identity.messageId,
      status: 'pending',
    });
    server.use(
      http.post(`${BASE}/v1/studio/chat-messages/${identity.messageId}/memory-draft`, async () => {
        await delay(150);
        return HttpResponse.json(draft, { status: 202 });
      }),
      http.get(`${BASE}/v1/studio/memory-drafts/${draft.id}`, () => HttpResponse.json(draft)),
    );
    const qc = client();
    const mounted = mountOnClient(qc);
    await waitFor(() => expect(mounted.flow.phase).toBe('requesting'));
    mounted.view.unmount();
    await waitFor(() => expect(mounted.flow.draftId).toBe(draft.id));
    expect(mounted.flow.phase).toBe('drafting');
    expect(get(toasts)).toHaveLength(0);
    qc.clear();
  });
});
