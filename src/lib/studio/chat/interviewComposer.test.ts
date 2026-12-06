import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearAllInterviewComposersForTesting,
  getInterviewComposer,
  rekeyInterviewComposer,
  type ComposerKey,
} from './interviewComposer.svelte';

afterEach(() => {
  clearAllInterviewComposersForTesting();
  vi.restoreAllMocks();
});

describe('InterviewComposer', () => {
  it('preserves text typed while a send is pending and clears only its snapshot', () => {
    vi.stubGlobal('crypto', { randomUUID: () => 'send-1' });
    const composer = getInterviewComposer('user', 'new:artist');
    composer.setText('first question');
    const pending = composer.begin();
    composer.setText('second question');
    composer.settle('accepted');
    expect(pending?.content).toBe('first question');
    expect(composer.text).toBe('second question');
  });

  it('keeps the draft and pending snapshot across the new chat re-key', () => {
    vi.stubGlobal('crypto', { randomUUID: () => 'send-1' });
    const newKey: ComposerKey = 'new:artist';
    const composer = getInterviewComposer('user', newKey);
    composer.setText('question');
    const pending = composer.begin();
    rekeyInterviewComposer('user', 'new:artist', 'chat-1');
    expect(getInterviewComposer('user', 'chat-1')).toBe(composer);
    expect(composer.pending?.clientMessageId).toBe(pending?.clientMessageId);
    expect(composer.pending?.content).toBe(pending?.content);
    expect(composer.text).toBe('question');
  });

  it('attachChat replaces the pending snapshot and the retry snapshot', () => {
    vi.stubGlobal('crypto', { randomUUID: () => 'send-1' });
    const composer = getInterviewComposer('user', 'new:artist');
    composer.setText('question');
    const original = composer.begin()!;
    const attached = composer.attachChat('chat-1');
    expect(attached).not.toBe(original);
    expect(attached).toMatchObject({ chatId: 'chat-1', createdChat: true });
    expect(composer.pending).toBe(attached);
    composer.settle('failed');
    const retry = composer.begin();
    expect(retry).toBe(attached);
  });

  it('refills only when the user has not typed a draft', () => {
    const composer = getInterviewComposer('user', 'chat-1');
    expect(composer.refill('old question')).toBe(true);
    composer.setText('new draft');
    expect(composer.refill('replace')).toBe(false);
    expect(composer.text).toBe('new draft');
  });
});
