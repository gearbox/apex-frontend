import { afterEach, describe, expect, it } from 'vitest';
import {
  attachWaitingFlow,
  clearAllMemoryDraftFlowsForTesting,
  findFlow,
  getMemoryDraftFlow,
} from './chatMemoryDraftFlows.svelte';
import type { DraftPhase } from './chatMemoryDraftFlows.svelte';

const identity = { messageId: 'message-1', chatId: 'chat-1', artistId: 'artist-1' };

afterEach(clearAllMemoryDraftFlowsForTesting);

describe('chat memory draft flows', () => {
  it('keeps one flow and key per user and message, and creates a new key for a failed retry', () => {
    const flow = getMemoryDraftFlow('user-1', identity);
    const key = flow.key;
    expect(getMemoryDraftFlow('user-1', identity)).toBe(flow);
    expect(getMemoryDraftFlow('user-2', identity)).not.toBe(flow);
    flow.phase = 'failed';
    const failedPhase: DraftPhase = flow.phase;
    expect(failedPhase).toBe('failed');
    flow.draftId = 'draft-failed';
    flow.newAttempt();
    expect(flow.phase).toBe('requesting');
    expect(flow.key).not.toBe(key);
    expect(flow.draftId).toBeNull();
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

  it('fills a completed draft form once so later reads preserve edits', () => {
    const flow = getMemoryDraftFlow('user-1', identity);
    const fields = {
      title: 'First title',
      body: 'A remembered day',
      occurred_on: '2026-12-12',
      themes: ['home'],
      imagery: ['rain'],
      salience: 3,
    };
    flow.fillFromDraft(fields);
    flow.form!.setTitle('My edit');
    flow.fillFromDraft({ ...fields, title: 'Later server title' });
    expect(flow.form?.title).toBe('My edit');
    expect(flow.phase).toBe('form');
  });
});
