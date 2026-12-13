import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '$lib/api/errors';
import { makeChatMemoryDraft } from '../../../mocks/factories/chat';
import type { MemorySaveDeps } from './chatMemoryDraftFlows.svelte';
import {
  attachWaitingFlow,
  clearAllMemoryDraftFlowsForTesting,
  findFlow,
  getMemoryDraftFlow,
} from './chatMemoryDraftFlows.svelte';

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

  it('attaches an in-progress draft to the waiting source message', () => {
    const flow = getMemoryDraftFlow('user-1', identity);
    flow.phase = 'waiting';
    expect(attachWaitingFlow('user-1', identity.messageId, 'draft-1')).toBe(true);
    expect(flow.draftId).toBe('draft-1');
    expect(flow.phase).toBe('drafting');
    expect(attachWaitingFlow('user-1', identity.messageId, 'draft-2')).toBe(false);
    expect(findFlow('user-1', identity.messageId)).toBe(flow);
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
