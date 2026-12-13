import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { ApiRequestError } from '$lib/api/errors';
import { studioKeys } from '$lib/queries/studio';
import { makeChatMemoryDraft } from '../../../mocks/factories/chat';
import type { MemorySaveDeps } from './chatMemoryDraftFlows.svelte';
import {
  clearAllMemoryDraftFlowsForTesting,
  findFlow,
  getMemoryDraftFlow,
  routeDraftFrame,
} from './chatMemoryDraftFlows.svelte';
import { createMemoryDraftEventSink } from './memoryDraftEventSink';

const identity = { messageId: 'message-1', chatId: 'chat-1', artistId: 'artist-1' };
const completeDraft = (id = 'draft-1') =>
  makeChatMemoryDraft({
    id,
    chat_id: identity.chatId,
    source_message_id: identity.messageId,
    status: 'complete',
    draft: { title: 'Draft title', body: 'A remembered day', themes: ['home'], imagery: ['rain'] },
  });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

afterEach(clearAllMemoryDraftFlowsForTesting);

const inProgressError = () =>
  new ApiRequestError({
    error: 'memory_draft_in_progress',
    message: 'In progress',
    status_code: 409,
  });

const otherPendingDraft = () =>
  makeChatMemoryDraft({
    id: 'draft-elsewhere',
    chat_id: identity.chatId,
    source_message_id: identity.messageId,
    status: 'complete',
    revision: 2,
    draft: { title: 'T', body: 'B', themes: [], imagery: [] },
  });

describe('chat memory draft flows', () => {
  it('keeps one flow and key per user and message, and creates a new key after a failed draft', () => {
    const flow = getMemoryDraftFlow('user-1', identity);
    const key = flow.key;
    expect(getMemoryDraftFlow('user-1', identity)).toBe(flow);
    expect(getMemoryDraftFlow('user-2', identity)).not.toBe(flow);
    flow.adoptDraft(makeChatMemoryDraft({ id: 'draft-failed', status: 'failed' }));
    flow.newAttempt();
    expect(flow.phase).toBe('requesting');
    expect(flow.key).not.toBe(key);
    expect(flow.draftId).toBeNull();
    expect(flow.linkDropped).toBe(false);
  });

  it('routes frames only to requesting or waiting flows without an existing draft', async () => {
    const requesting = getMemoryDraftFlow('requesting-user', identity);
    const post = deferred<never>();
    const request = requesting.request({ request: () => post.promise });
    expect(routeDraftFrame('requesting-user', identity.messageId, 'announced-draft')).toBe(false);
    expect(requesting.draftId).toBeNull();
    expect(requesting.phase).toBe('requesting');
    post.reject(inProgressError());
    await request;
    expect(requesting.draftId).toBe('announced-draft');
    expect(requesting.phase).toBe('drafting');

    const waiting = getMemoryDraftFlow('waiting-user', identity);
    waiting.phase = 'waiting';
    expect(routeDraftFrame('waiting-user', identity.messageId, 'draft-waiting')).toBe(true);
    expect(waiting.draftId).toBe('draft-waiting');
    expect(waiting.phase).toBe('drafting');
    expect(routeDraftFrame('waiting-user', identity.messageId, 'draft-second')).toBe(false);

    for (const [index, phase] of (
      ['drafting', 'form', 'saving', 'saved', 'failed'] as const
    ).entries()) {
      const userId = `ignored-user-${index}`;
      const flow = getMemoryDraftFlow(userId, identity);
      flow.phase = phase;
      expect(routeDraftFrame(userId, identity.messageId, 'ignored-draft')).toBe(false);
      expect(flow.draftId).toBeNull();
    }

    const alreadyLinked = getMemoryDraftFlow('linked-user', identity);
    alreadyLinked.phase = 'waiting';
    alreadyLinked.draftId = 'existing-draft';
    expect(routeDraftFrame('linked-user', identity.messageId, 'ignored-draft')).toBe(false);
    expect(alreadyLinked.draftId).toBe('existing-draft');
    expect(findFlow('waiting-user', identity.messageId)).toBe(waiting);
  });

  it('T3: does not attach a frame noted before any request was sent', async () => {
    const flow = getMemoryDraftFlow('write-it-myself-user', identity);
    const routed = routeDraftFrame(
      'write-it-myself-user',
      identity.messageId,
      'draft-from-an-hour-ago',
    );
    expect(routed).toBe(false);

    await flow.request({
      request: async () => {
        throw inProgressError();
      },
    });

    expect(flow.draftId).toBeNull();
    expect(flow.phase).toBe('waiting');
  });

  it('attaches a draft whose frame arrived before the 409 response', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const draft = otherPendingDraft();
    const completed = { ...draft, status: 'complete' as const };
    const sink = createMemoryDraftEventSink({
      queryClient,
      userId: 'frame-before-409',
      fetchDraft: vi.fn().mockResolvedValue(completed),
      notify: vi.fn(),
      sleep: () => Promise.resolve(),
    });
    sink.start();
    const flow = getMemoryDraftFlow('frame-before-409', identity);
    const post = deferred<never>();
    const requested = flow.request({ request: () => post.promise });

    sink.updated({
      draft_id: draft.id,
      chat_id: draft.chat_id,
      source_message_id: draft.source_message_id,
      status: 'complete',
      revision: 2,
    });
    await vi.waitFor(() =>
      expect(queryClient.getQueryData(studioKeys.memoryDraft(draft.id))).toBeTruthy(),
    );
    post.reject(inProgressError());
    await requested;

    expect(flow.draftId).toBe(draft.id);
    expect(['drafting', 'form']).toContain(flow.phase);
    sink.dispose();
    queryClient.clear();
  });

  it('discards a frame announced during the request when our own 202 arrives', async () => {
    const queryClient = new QueryClient();
    const announced = otherPendingDraft();
    const own = makeChatMemoryDraft({
      id: 'draft-own',
      chat_id: identity.chatId,
      source_message_id: identity.messageId,
      status: 'pending',
      revision: 1,
    });
    const sink = createMemoryDraftEventSink({
      queryClient,
      userId: 'own-202-wins',
      fetchDraft: vi.fn().mockResolvedValue(announced),
      notify: vi.fn(),
      sleep: () => Promise.resolve(),
    });
    sink.start();
    const flow = getMemoryDraftFlow('own-202-wins', identity);
    const post = deferred<typeof own>();
    const requested = flow.request({ request: () => post.promise });
    sink.updated({
      draft_id: announced.id,
      chat_id: announced.chat_id,
      source_message_id: announced.source_message_id,
      status: 'complete',
      revision: 2,
    });
    post.resolve(own);
    await requested;

    expect(flow.draftId).toBe(own.id);
    sink.dispose();
    queryClient.clear();
  });

  it('a 409 with no announced frame adopts a cached pending draft for the message', async () => {
    const flow = getMemoryDraftFlow('cached-pending-user', identity);
    const pending = makeChatMemoryDraft({
      id: 'draft-cached-pending',
      chat_id: identity.chatId,
      source_message_id: identity.messageId,
      status: 'pending',
    });
    const findPendingDraft = vi.fn(() => pending);
    await flow.request({
      request: async () => {
        throw inProgressError();
      },
      findPendingDraft,
    });
    expect(findPendingDraft).toHaveBeenCalledWith(identity.messageId);
    expect(flow.draftId).toBe(pending.id);
    expect(flow.phase).toBe('drafting');
  });

  it('a 409 with no announced frame and no cached pending draft waits', async () => {
    const flow = getMemoryDraftFlow('no-cached-pending-user', identity);
    const findPendingDraft = vi.fn(() => undefined);
    await flow.request({
      request: async () => {
        throw inProgressError();
      },
      findPendingDraft,
    });
    expect(findPendingDraft).toHaveBeenCalledWith(identity.messageId);
    expect(flow.phase).toBe('waiting');
    expect(flow.draftId).toBeNull();
  });

  it('a non-409 failure clears the announced frame before retry', async () => {
    const flow = getMemoryDraftFlow('cleared-announcement-user', identity);
    const failedRequest = deferred<never>();
    const request = vi
      .fn<() => Promise<ReturnType<typeof makeChatMemoryDraft>>>()
      .mockReturnValueOnce(failedRequest.promise)
      .mockRejectedValueOnce(inProgressError());
    const firstAttempt = flow.request({ request });
    expect(routeDraftFrame('cleared-announcement-user', identity.messageId, 'stale-draft')).toBe(
      false,
    );
    failedRequest.reject(new Error('network failure'));
    await firstAttempt;
    expect(flow.phase).toBe('failed');
    flow.retryRequest();
    await flow.request({ request });
    expect(flow.phase).toBe('waiting');
    expect(flow.draftId).toBeNull();
  });

  describe('adoptDraft', () => {
    it('adopts pending drafts for an unlinked attempt and moves requesting or waiting to drafting', () => {
      const requesting = getMemoryDraftFlow('user-1', identity);
      expect(requesting.adoptDraft(makeChatMemoryDraft({ id: 'draft-pending' }))).toBe(true);
      expect(requesting.draftId).toBe('draft-pending');
      expect(requesting.phase).toBe('drafting');

      const waiting = getMemoryDraftFlow('user-2', identity);
      waiting.phase = 'waiting';
      expect(waiting.adoptDraft(makeChatMemoryDraft({ id: 'draft-waiting' }))).toBe(true);
      expect(waiting.phase).toBe('drafting');
    });

    it('fills a complete draft once, preserves edits, and restores form after a deep link', () => {
      const flow = getMemoryDraftFlow('user-1', identity);
      expect(flow.adoptDraft(completeDraft())).toBe(true);
      flow.form!.setTitle('My edit');
      flow.phase = 'drafting';
      expect(flow.adoptDraft(completeDraft())).toBe(true);
      expect(flow.phase).toBe('form');
      expect(flow.form?.title).toBe('My edit');
    });

    it('only records the draft id while saving or saved', () => {
      const flow = getMemoryDraftFlow('user-1', identity);
      flow.adoptDraft(completeDraft());
      flow.phase = 'saving';
      expect(flow.adoptDraft(completeDraft())).toBe(true);
      expect(flow.phase).toBe('saving');
      flow.phase = 'saved';
      expect(flow.adoptDraft(completeDraft())).toBe(true);
      expect(flow.phase).toBe('saved');
    });

    it('ignores a superseded draft except when the current attempt failed', () => {
      const flow = getMemoryDraftFlow('user-1', identity);
      flow.adoptDraft(completeDraft('newer'));
      expect(flow.adoptDraft(completeDraft('older'))).toBe(false);
      expect(flow.draftId).toBe('newer');

      flow.phase = 'failed';
      flow.aiError = new Error('request failed');
      flow.linkDropped = true;
      expect(flow.adoptDraft(makeChatMemoryDraft({ id: 'older', status: 'pending' }))).toBe(true);
      expect(flow.draftId).toBe('older');
      expect(flow.phase).toBe('drafting');
      expect(flow.form).toBeNull();
      expect(flow.linkDropped).toBe(false);
      expect(flow.aiError).toBeNull();
    });

    it('moves a failed server draft to failed', () => {
      const flow = getMemoryDraftFlow('user-1', identity);
      expect(flow.adoptDraft(makeChatMemoryDraft({ id: 'draft-failed', status: 'failed' }))).toBe(
        true,
      );
      expect(flow.phase).toBe('failed');
    });
  });

  it('request settles the flow without a component for pending, complete, 409 and 402 results', async () => {
    const pendingFlow = getMemoryDraftFlow('user-1', identity);
    const request = vi.fn(async () => makeChatMemoryDraft({ id: 'pending' }));
    await pendingFlow.request({ request });
    expect(pendingFlow.phase).toBe('drafting');

    const completeFlow = getMemoryDraftFlow('user-2', identity);
    await completeFlow.request({ request: async () => completeDraft('complete') });
    expect(completeFlow.phase).toBe('form');
    expect(completeFlow.form?.body).toBe('A remembered day');

    const waitingFlow = getMemoryDraftFlow('user-3', identity);
    await waitingFlow.request({
      request: async () => {
        throw new ApiRequestError({
          error: 'memory_draft_in_progress',
          message: 'In progress',
          status_code: 409,
        });
      },
    });
    expect(waitingFlow.phase).toBe('waiting');
    expect(waitingFlow.aiError).toBeNull();

    const failedFlow = getMemoryDraftFlow('user-4', identity);
    const paymentError = new ApiRequestError({
      error: 'not_enough_tokens',
      message: 'Not enough tokens',
      status_code: 402,
    });
    await failedFlow.request({ request: async () => Promise.reject(paymentError) });
    expect(failedFlow.phase).toBe('failed');
    expect(failedFlow.aiError).toBe(paymentError);
  });

  it('request is single-flight and clears itself after settling', async () => {
    const flow = getMemoryDraftFlow('user-single-flight', identity);
    const firstResponse = deferred<ReturnType<typeof makeChatMemoryDraft>>();
    const secondResponse = deferred<ReturnType<typeof makeChatMemoryDraft>>();
    const request = vi
      .fn()
      .mockReturnValueOnce(firstResponse.promise)
      .mockReturnValueOnce(secondResponse.promise);
    const first = flow.request({ request });
    const concurrent = flow.request({ request });
    expect(concurrent).toBe(first);
    expect(request).toHaveBeenCalledTimes(1);

    firstResponse.resolve(makeChatMemoryDraft({ id: 'draft-first' }));
    await first;
    flow.phase = 'requesting';
    flow.draftId = null;
    const next = flow.request({ request });
    expect(request).toHaveBeenCalledTimes(2);
    secondResponse.resolve(makeChatMemoryDraft({ id: 'draft-second' }));
    await next;

    const syncFailureFlow = getMemoryDraftFlow('user-sync-throw', identity);
    const syncRequest = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('synchronous failure');
      })
      .mockResolvedValueOnce(makeChatMemoryDraft({ id: 'draft-after-sync-throw' }));
    await syncFailureFlow.request({ request: syncRequest });
    expect(syncFailureFlow.phase).toBe('failed');
    syncFailureFlow.retryRequest();
    await syncFailureFlow.request({ request: syncRequest });
    expect(syncRequest).toHaveBeenCalledTimes(2);
    expect(syncFailureFlow.phase).toBe('drafting');
  });

  it('saves AI with its draft link unless dropped, while manual save never includes it', async () => {
    const flow = getMemoryDraftFlow('user-1', identity);
    flow.adoptDraft(completeDraft());
    const calls: Array<Parameters<MemorySaveDeps['create']>[0]> = [];
    const create = vi.fn<MemorySaveDeps['create']>(async (input) => {
      calls.push(input);
    });
    const payload = flow.form!.toPayload();

    await expect(flow.saveDraft(payload, { create })).resolves.toBe('saved');
    expect(create).toHaveBeenLastCalledWith({
      artistId: identity.artistId,
      body: expect.objectContaining({ from_draft_id: 'draft-1' }),
    });

    const dropped = getMemoryDraftFlow('user-2', identity);
    dropped.adoptDraft(completeDraft());
    dropped.dropLink();
    await expect(dropped.saveDraft(dropped.form!.toPayload(), { create })).resolves.toBe('saved');
    expect(calls[1]?.body).not.toHaveProperty('from_draft_id');

    const manual = getMemoryDraftFlow('user-3', identity);
    manual.adoptDraft(completeDraft());
    const aiPhase = manual.phase;
    manual.openManual({ content: 'A handwritten memory' });
    await expect(manual.saveManual(manual.manualForm!.toPayload(), { create })).resolves.toBe(
      'saved',
    );
    expect(calls[2]?.body).not.toHaveProperty('from_draft_id');
    expect(manual.phase).toBe(aiPhase);
    expect(manual.manualPhase).toBe('idle');
    expect(manual.manualForm).toBeNull();
  });

  it('saveDraft is a no-op while saving', async () => {
    const flow = getMemoryDraftFlow('user-1', identity);
    flow.adoptDraft(completeDraft());
    const pending = deferred<void>();
    const create = vi.fn(() => pending.promise);
    const first = flow.saveDraft(flow.form!.toPayload(), { create });
    await expect(flow.saveDraft(flow.form!.toPayload(), { create })).resolves.toBe('busy');
    expect(create).toHaveBeenCalledTimes(1);
    pending.resolve();
    await expect(first).resolves.toBe('saved');
  });
});
