import { afterEach, describe, expect, it } from 'vitest';
import { clearAllRunFormsForTesting, clearRunFormsForUser, getRunForms } from './runForms.svelte';

afterEach(() => clearAllRunFormsForTesting());

describe('RunForms registry', () => {
  it('keeps one draft per user and track and clears submitted fields while retaining pins', () => {
    const forms = getRunForms('user-a', 'track-1');
    forms.plan.brief = 'A remembered brief';
    forms.plan.memoryIds = ['memory-2', 'memory-1'];
    forms.plan.autoFill = false;
    forms.rememberFailure('plan', {
      key: 'request-key',
      snapshot: '{}',
      body: { kind: 'plan', brief: 'A remembered brief', memory_ids: [], auto_fill: true },
    });

    expect(getRunForms('user-a', 'track-1')).toBe(forms);
    expect(getRunForms('user-a', 'track-2')).not.toBe(forms);
    expect(getRunForms('user-b', 'track-1')).not.toBe(forms);

    forms.clear('plan');
    expect(forms.plan).toMatchObject({
      brief: '',
      language: '',
      memoryIds: ['memory-2', 'memory-1'],
      autoFill: false,
    });
    expect(forms.lastAttempt('plan')).toBeUndefined();
    expect(forms.lyrics.memoryIds).toEqual([]);
  });

  it('clears all drafts belonging to one user only', () => {
    const userA = getRunForms('user-a', 'track-1');
    const userB = getRunForms('user-b', 'track-1');
    userA.plan.brief = 'private';
    clearRunFormsForUser('user-a');
    expect(getRunForms('user-a', 'track-1')).not.toBe(userA);
    expect(getRunForms('user-b', 'track-1')).toBe(userB);
  });

  it('restores the accepted request on Try again with a fresh idempotency attempt', () => {
    const forms = getRunForms('user-a', 'track-1');
    const body = {
      kind: 'lyrics' as const,
      plan_version_id: 'plan-v2',
      language: 'en',
      line_syllables: { min: 5, max: 8 },
      avoid_words: ['rain'],
      memory_ids: ['memory-1'],
      auto_fill: false,
    };
    forms.lyrics.brief = 'Short chorus';
    forms.rememberAccepted('lyrics', body);
    forms.clear('lyrics');

    expect(forms.lyrics.brief).toBe('');
    expect(forms.restoreRetryDraft('lyrics')).toEqual(body);
    expect(forms.lyrics).toMatchObject({
      brief: '',
      language: 'en',
      minSyllables: '5',
      maxSyllables: '8',
      avoidWords: ['rain'],
      memoryIds: ['memory-1'],
      autoFill: false,
    });
    expect(forms.lastAttempt('lyrics')).toBeUndefined();
  });

  it('a retried submission can be remembered as accepted', () => {
    const forms = getRunForms('user-retry', 'track-retry');
    const body = { kind: 'plan' as const, brief: 'first', memory_ids: ['m1'], auto_fill: true };
    forms.rememberFailure('plan', { key: 'same-key', snapshot: 'snapshot', body });

    // The retry re-sends the stored payload, which then becomes the accepted request.
    const retried = forms.retry('plan', 'snapshot')!;
    expect(() => forms.rememberAccepted('plan', retried.body)).not.toThrow();
    expect(forms.restoreRetryDraft('plan')).toEqual(body);
  });

  it('invalidates a failed idempotency retry as soon as a form edit occurs', () => {
    const forms = getRunForms('user-edit', 'track-edit');
    forms.rememberFailure('plan', {
      key: 'same-key',
      snapshot: '{"kind":"plan","brief":"first"}',
      body: { kind: 'plan', brief: 'first', memory_ids: [], auto_fill: true },
    });
    expect(forms.retry('plan', '{"kind":"plan","brief":"first"}')?.key).toBe('same-key');
    forms.invalidateRetry('plan');
    expect(forms.retry('plan', '{"kind":"plan","brief":"first"}')).toBeUndefined();
  });
});
