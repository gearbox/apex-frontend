import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { delay, http, HttpResponse } from 'msw';
import { makeChatMemoryDraft } from '../../../mocks/factories/chat';
import { MOCK_BASE_URL as BASE } from '../../../mocks/config';
import { server } from '../../../mocks/server';
import { studioKeys } from '$lib/queries/studio';
import {
  clearAllMemoryDraftFlowsForTesting,
  getMemoryDraftFlow,
} from './chatMemoryDraftFlows.svelte';
import { createMemoryDraftEventSink } from './memoryDraftEventSink';

const identity = { messageId: 'message-1', chatId: 'chat-1', artistId: 'artist-1' };

afterEach(clearAllMemoryDraftFlowsForTesting);

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}

describe('memory draft event sink', () => {
  it('routes a pending draft written to the cache to a waiting flow', () => {
    const queryClient = new QueryClient();
    const flow = getMemoryDraftFlow('user-1', identity);
    flow.phase = 'waiting';
    const sink = createMemoryDraftEventSink({ queryClient, userId: 'user-1' });
    sink.start();
    const pending = makeChatMemoryDraft({
      id: 'draft-cache-write',
      chat_id: identity.chatId,
      source_message_id: identity.messageId,
      status: 'pending',
    });

    queryClient.setQueryData(studioKeys.memoryDraft(pending.id), pending);

    expect(flow.phase).toBe('drafting');
    expect(flow.draftId).toBe(pending.id);
    sink.dispose();
    queryClient.clear();
  });

  it('does not route a finished cached draft to a waiting flow', () => {
    const queryClient = new QueryClient();
    const flow = getMemoryDraftFlow('user-1', identity);
    flow.phase = 'waiting';
    const sink = createMemoryDraftEventSink({ queryClient, userId: 'user-1' });
    sink.start();
    const complete = makeChatMemoryDraft({
      id: 'draft-finished-cache-write',
      chat_id: identity.chatId,
      source_message_id: identity.messageId,
      status: 'complete',
      draft: { title: 'T', body: 'B', themes: [], imagery: [] },
    });

    queryClient.setQueryData(studioKeys.memoryDraft(complete.id), complete);

    expect(flow.phase).toBe('waiting');
    expect(flow.draftId).toBeNull();
    sink.dispose();
    queryClient.clear();
  });

  it('does not lose a terminal frame that arrives during an in-flight read', async () => {
    const pending = makeChatMemoryDraft({ id: 'draft-race', status: 'pending', revision: 1 });
    const complete = {
      ...pending,
      status: 'complete' as const,
      revision: 2,
      draft: { title: 'T', body: 'B', themes: [], imagery: [] },
    };
    let serverDraft: typeof pending | typeof complete = pending;
    let gets = 0;
    server.use(
      http.get(`${BASE}/v1/studio/memory-drafts/${pending.id}`, async () => {
        gets += 1;
        const snapshot = serverDraft;
        await delay(200);
        return HttpResponse.json(snapshot);
      }),
    );
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const notify = vi.fn();
    const sink = createMemoryDraftEventSink({ queryClient, userId: 'user-1', notify });
    sink.start();
    const frame = {
      draft_id: pending.id,
      chat_id: pending.chat_id,
      source_message_id: pending.source_message_id,
    };

    sink.updated({ ...frame, status: 'pending', revision: 1 });
    await delay(20);
    serverDraft = complete;
    sink.updated({ ...frame, status: 'complete', revision: 2 });

    await vi.waitFor(() =>
      expect(
        queryClient.getQueryData<typeof complete>(studioKeys.memoryDraft(pending.id))?.status,
      ).toBe('complete'),
    );
    expect(notify).toHaveBeenCalledTimes(1);
    expect(gets).toBeGreaterThanOrEqual(2);
    sink.dispose();
    queryClient.clear();
  });

  it('attaches a waiting flow and notifies an uncached terminal draft once', async () => {
    const queryClient = new QueryClient();
    const completed = makeChatMemoryDraft({
      status: 'complete',
      revision: 2,
      draft: { title: 'Title', body: 'Body', themes: [], imagery: [] },
    });
    const notify = vi.fn();
    const flow = getMemoryDraftFlow('user-1', identity);
    flow.phase = 'waiting';
    const sink = createMemoryDraftEventSink({
      queryClient,
      userId: 'user-1',
      fetchDraft: vi.fn().mockResolvedValue(completed),
      notify,
    });
    sink.start();
    sink.updated({
      draft_id: completed.id,
      chat_id: completed.chat_id,
      source_message_id: identity.messageId,
      status: 'complete',
      revision: 2,
    });
    await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
    expect(flow.draftId).toBe(completed.id);
    expect(flow.phase).toBe('drafting');
    sink.updated({
      draft_id: completed.id,
      chat_id: completed.chat_id,
      source_message_id: identity.messageId,
      status: 'complete',
      revision: 2,
    });
    expect(notify).toHaveBeenCalledTimes(1);
    sink.dispose();
    queryClient.clear();
  });

  it('notifies a cached pending-to-terminal transition seen by reconciliation', async () => {
    const queryClient = new QueryClient();
    const pending = makeChatMemoryDraft({ id: 'draft-pending', status: 'pending', revision: 1 });
    const completed = {
      ...pending,
      status: 'complete' as const,
      revision: 2,
      draft: { title: 'T', body: 'B', themes: [], imagery: [] },
    };
    queryClient.setQueryData(studioKeys.memoryDraft(pending.id), pending);
    const notify = vi.fn();
    const fetchDraft = vi.fn().mockResolvedValue(completed);
    const sink = createMemoryDraftEventSink({ queryClient, userId: 'user-1', fetchDraft, notify });
    sink.start();
    await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
    await sink.reconcile();
    expect(fetchDraft).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(studioKeys.memoryDraft(pending.id))).toMatchObject({
      status: 'complete',
      revision: 2,
    });
    sink.dispose();
    queryClient.clear();
  });

  it('fetches only when an event revision is newer than the cached draft', async () => {
    const queryClient = new QueryClient();
    const cached = makeChatMemoryDraft({
      id: 'draft-known',
      status: 'complete',
      revision: 4,
      draft: { title: 'T', body: 'B', themes: [], imagery: [] },
    });
    queryClient.setQueryData(studioKeys.memoryDraft(cached.id), cached);
    const fetchDraft = vi.fn().mockResolvedValue({ ...cached, revision: 5 });
    const sink = createMemoryDraftEventSink({ queryClient, userId: 'user-1', fetchDraft });
    sink.start();
    sink.updated({ ...cached, draft_id: cached.id, revision: 4 });
    expect(fetchDraft).not.toHaveBeenCalled();
    sink.updated({ ...cached, draft_id: cached.id, revision: 5 });
    await vi.waitFor(() => expect(fetchDraft).toHaveBeenCalledTimes(1));
    sink.dispose();
    queryClient.clear();
  });

  it('starts one read per draft while one is in flight', async () => {
    const queryClient = new QueryClient();
    const pending = deferred<ReturnType<typeof makeChatMemoryDraft>>();
    const fetchDraft = vi.fn(() => pending.promise);
    const draft = makeChatMemoryDraft({ id: 'draft-single-flight', revision: 2 });
    const sink = createMemoryDraftEventSink({ queryClient, userId: 'user-1', fetchDraft });
    sink.updated({ ...draft, draft_id: draft.id, revision: 1 });
    sink.updated({ ...draft, draft_id: draft.id, revision: 2 });
    expect(fetchDraft).toHaveBeenCalledTimes(1);
    pending.resolve(draft);
    await vi.waitFor(() =>
      expect(queryClient.getQueryData(studioKeys.memoryDraft(draft.id))).toEqual(draft),
    );
    sink.dispose();
    queryClient.clear();
  });

  it('re-reads up to the catch-up limit when the server lags, then stops', async () => {
    const queryClient = new QueryClient();
    const draft = makeChatMemoryDraft({ id: 'draft-lagging', revision: 1 });
    const fetchDraft = vi.fn().mockResolvedValue(draft);
    const sleep = vi.fn().mockResolvedValue(undefined);
    const sink = createMemoryDraftEventSink({ queryClient, userId: 'user-1', fetchDraft, sleep });
    sink.updated({ ...draft, draft_id: draft.id, revision: 2 });
    await vi.waitFor(() => expect(fetchDraft).toHaveBeenCalledTimes(4));
    expect(sleep).toHaveBeenCalledTimes(3);
    sink.dispose();
    queryClient.clear();
  });

  it('notifies an uncached terminal draft once, even after catch-up reads', async () => {
    const queryClient = new QueryClient();
    const complete = makeChatMemoryDraft({
      id: 'draft-terminal-catch-up',
      status: 'complete',
      revision: 1,
      draft: { title: 'T', body: 'B', themes: [], imagery: [] },
    });
    const fetchDraft = vi.fn().mockResolvedValue(complete);
    const notify = vi.fn();
    const sink = createMemoryDraftEventSink({
      queryClient,
      userId: 'user-1',
      fetchDraft,
      notify,
      sleep: () => Promise.resolve(),
    });
    sink.updated({ ...complete, draft_id: complete.id, revision: 2 });
    await vi.waitFor(() => expect(fetchDraft).toHaveBeenCalledTimes(4));
    expect(notify).toHaveBeenCalledTimes(1);
    sink.dispose();
    queryClient.clear();
  });

  it('reconcile shares the in-flight read', async () => {
    const queryClient = new QueryClient();
    const pendingDraft = makeChatMemoryDraft({
      id: 'draft-reconcile',
      status: 'pending',
      revision: 1,
    });
    queryClient.setQueryData(studioKeys.memoryDraft(pendingDraft.id), pendingDraft);
    const response = deferred<ReturnType<typeof makeChatMemoryDraft>>();
    const fetchDraft = vi.fn(() => response.promise);
    const sink = createMemoryDraftEventSink({ queryClient, userId: 'user-1', fetchDraft });
    sink.start();
    const reconciliation = sink.reconcile();
    expect(fetchDraft).toHaveBeenCalledTimes(1);
    response.resolve({ ...pendingDraft, revision: 2 });
    await reconciliation;
    await vi.waitFor(() =>
      expect(queryClient.getQueryData(studioKeys.memoryDraft(pendingDraft.id))).toMatchObject({
        revision: 2,
      }),
    );
    sink.dispose();
    queryClient.clear();
  });

  it('does not apply or continue a catch-up read after dispose', async () => {
    const queryClient = new QueryClient();
    const response = deferred<ReturnType<typeof makeChatMemoryDraft>>();
    const draft = makeChatMemoryDraft({ id: 'draft-disposed', revision: 1 });
    const fetchDraft = vi.fn(() => response.promise);
    const sleep = vi.fn().mockResolvedValue(undefined);
    const sink = createMemoryDraftEventSink({ queryClient, userId: 'user-1', fetchDraft, sleep });
    sink.updated({ ...draft, draft_id: draft.id, revision: 2 });
    expect(fetchDraft).toHaveBeenCalledTimes(1);
    sink.dispose();
    response.resolve(draft);
    await Promise.resolve();
    await Promise.resolve();
    expect(queryClient.getQueryData(studioKeys.memoryDraft(draft.id))).toBeUndefined();
    expect(fetchDraft).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
    queryClient.clear();
  });
});
