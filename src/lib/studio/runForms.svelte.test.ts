import { afterEach, describe, expect, it } from 'vitest';
import { clearAllRunFormsForTesting, clearRunFormsForUser, getRunForms } from './runForms.svelte';

afterEach(() => clearAllRunFormsForTesting());

describe('RunForms registry', () => {
  it('keeps one draft per user and track', () => {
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

    expect(forms.lyrics.memoryIds).toEqual([]);
  });

  it('clearIfUnchanged clears an unchanged draft but keeps memory pins and auto-fill', () => {
    const forms = getRunForms('user-clear', 'track-clear');
    forms.plan.brief = 'A remembered brief';
    forms.plan.language = 'sr';
    forms.plan.memoryIds = ['memory-2', 'memory-1'];
    forms.plan.autoFill = false;
    forms.rememberFailure('plan', {
      key: 'request-key',
      snapshot: '{}',
      body: { kind: 'plan', brief: 'A remembered brief', memory_ids: [], auto_fill: true },
    });
    const { draft } = forms.begin('plan');

    expect(forms.clearIfUnchanged('plan', draft)).toBe(true);
    expect(forms.plan).toMatchObject({
      brief: '',
      language: '',
      memoryIds: ['memory-2', 'memory-1'],
      autoFill: false,
    });
    expect(forms.lastAttempt('plan')).toBeUndefined();
  });

  it('clearIfUnchanged keeps a draft edited after the snapshot and drops the spent retry record', () => {
    const forms = getRunForms('user-edited', 'track-edited');
    forms.plan.brief = 'First edit';
    forms.rememberFailure('plan', {
      key: 'spent-key',
      snapshot: 'request',
      body: { kind: 'plan', brief: 'First edit', memory_ids: [], auto_fill: true },
    });
    const { draft } = forms.begin('plan');
    forms.plan.brief = 'Second edit';

    expect(forms.clearIfUnchanged('plan', draft)).toBe(false);
    expect(forms.plan.brief).toBe('Second edit');
    expect(forms.lastAttempt('plan')).toBeUndefined();
  });

  it('begin refuses a second pending submission; settle releases it', () => {
    const forms = getRunForms('user-pending', 'track-pending');
    const first = forms.begin('plan');

    expect(forms.pending).toEqual(first);
    expect(() => forms.begin('lyrics')).toThrow(
      'A run submission is already pending for this track',
    );
    forms.settle();
    expect(forms.pending).toBeNull();
    expect(forms.begin('lyrics').kind).toBe('lyrics');
  });

  it('clears all drafts belonging to one user only', () => {
    const userA = getRunForms('user-a', 'track-1');
    const userB = getRunForms('user-b', 'track-1');
    userA.plan.brief = 'private';
    clearRunFormsForUser('user-a');
    expect(getRunForms('user-a', 'track-1')).not.toBe(userA);
    expect(getRunForms('user-b', 'track-1')).toBe(userB);
  });

  it('restores the snapshot of the selected run, not the newest of its kind', () => {
    const forms = getRunForms('user-a', 'track-1');
    const older = {
      kind: 'plan' as const,
      brief: 'brief of run A',
      memory_ids: ['memory-a'],
      auto_fill: false,
    };
    const newer = {
      kind: 'plan' as const,
      brief: 'brief of run B',
      memory_ids: ['memory-b'],
      auto_fill: true,
    };
    forms.rememberAccepted('run-a', older);
    forms.rememberAccepted('run-b', newer);

    expect(forms.restoreForRun({ id: 'run-a', kind: 'plan' })).toEqual(older);
    expect(forms.plan).toMatchObject({ brief: 'brief of run A', memoryIds: ['memory-a'] });
    expect(forms.lastAttempt('lyrics')).toBeUndefined();
  });

  it('evicts the oldest accepted run after retaining 20 snapshots', () => {
    const forms = getRunForms('user-a', 'track-1');
    const body = (brief: string) => ({
      kind: 'plan' as const,
      brief,
      memory_ids: [],
      auto_fill: true,
    });
    for (let index = 0; index < 20; index++) {
      forms.rememberAccepted(`run-${index}`, body(`brief ${index}`));
    }

    // Updating a replayed id keeps its original acceptance position in the eviction order.
    forms.rememberAccepted('run-0', body('replayed brief'));
    forms.rememberAccepted('run-20', body('brief 20'));

    expect(forms.restoreForRun({ id: 'run-0', kind: 'plan' })).toBeNull();
    expect(forms.restoreForRun({ id: 'run-1', kind: 'plan' })).toMatchObject({
      brief: 'brief 1',
    });
    expect(forms.restoreForRun({ id: 'run-20', kind: 'plan' })).toMatchObject({
      brief: 'brief 20',
    });
  });

  it('a retried submission can be remembered as accepted', () => {
    const forms = getRunForms('user-retry', 'track-retry');
    const body = { kind: 'plan' as const, brief: 'first', memory_ids: ['m1'], auto_fill: true };
    forms.rememberFailure('plan', { key: 'same-key', snapshot: 'snapshot', body });

    // The retry re-sends the stored payload, which then becomes the accepted request.
    const retried = forms.retry('plan', 'snapshot')!;
    expect(() => forms.rememberAccepted('run-1', retried.body)).not.toThrow();
    expect(forms.restoreForRun({ id: 'run-1', kind: 'plan' })).toEqual(body);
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
