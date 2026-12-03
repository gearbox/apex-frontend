import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SunoGenerateForm,
  applyRememberedSunoModel,
  buildGenerationBody,
  clearAllSunoGenerateFormsForTesting,
  clearSunoGenerateFormsForUser,
  getSunoGenerateForm,
  rememberSunoModel,
} from './sunoGenerateForm.svelte';

afterEach(() => {
  clearAllSunoGenerateFormsForTesting();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('Suno generation form', () => {
  it.each([
    {
      instrumental: true,
      artistHasVoice: true,
      voice: 'artist' as const,
      vocalGender: 'male' as const,
      expected: {},
    },
    {
      instrumental: true,
      artistHasVoice: false,
      voice: 'none' as const,
      vocalGender: 'female' as const,
      expected: {},
    },
    {
      instrumental: false,
      artistHasVoice: true,
      voice: 'artist' as const,
      vocalGender: 'male' as const,
      expected: {},
    },
    {
      instrumental: false,
      artistHasVoice: true,
      voice: 'artist' as const,
      vocalGender: null,
      expected: {},
    },
    {
      instrumental: false,
      artistHasVoice: true,
      voice: 'none' as const,
      vocalGender: null,
      expected: { voice_id: null },
    },
    {
      instrumental: false,
      artistHasVoice: true,
      voice: 'none' as const,
      vocalGender: 'male' as const,
      expected: { voice_id: null, vocal_gender: 'male' },
    },
    {
      instrumental: false,
      artistHasVoice: true,
      voice: 'none' as const,
      vocalGender: 'female' as const,
      expected: { voice_id: null, vocal_gender: 'female' },
    },
    {
      instrumental: false,
      artistHasVoice: false,
      voice: 'none' as const,
      vocalGender: null,
      expected: {},
    },
    {
      instrumental: false,
      artistHasVoice: false,
      voice: 'artist' as const,
      vocalGender: 'male' as const,
      expected: { vocal_gender: 'male' },
    },
    {
      instrumental: false,
      artistHasVoice: false,
      voice: 'none' as const,
      vocalGender: 'female' as const,
      expected: { vocal_gender: 'female' },
    },
  ])('builds a valid voice/gender body for $voice, instrumental=$instrumental', (row) => {
    const body = buildGenerationBody({
      pair: { planVersionId: 'plan-id', lyricsVersionId: 'lyrics-id' },
      values: { model: 'V5', voice: row.voice, vocalGender: row.vocalGender },
      instrumental: row.instrumental,
      artistHasVoice: row.artistHasVoice,
    });
    expect(body).toEqual({
      plan_version_id: 'plan-id',
      lyrics_version_id: 'lyrics-id',
      model: 'V5',
      ...row.expected,
    });
    expect(body.voice_id != null && body.vocal_gender !== undefined).toBe(false);
  });

  it('keeps a retry key only for the identical canonical body', () => {
    const form = new SunoGenerateForm();
    const body = { plan_version_id: 'plan', lyrics_version_id: null };
    const first = form.keyFor(body);
    form.rememberRetryable(first, body);
    expect(form.keyFor({ lyrics_version_id: null, plan_version_id: 'plan' })).toBe(first);
    const changed = { ...body, model: 'V5' };
    expect(form.keyFor(changed)).not.toBe(first);
    form.rememberRetryable(first, body);
    form.forgetAttempt();
    expect(form.keyFor(body)).not.toBe(first);
  });

  it('remembers models only while allowed and clears only the departing user form', () => {
    const departing = getSunoGenerateForm('user-a', 'track');
    const other = getSunoGenerateForm('user-b', 'track');
    departing.values.model = 'V5';
    rememberSunoModel('user-a', 'V5');
    const restored = new SunoGenerateForm();
    applyRememberedSunoModel(restored, 'user-a', ['V5']);
    expect(restored.values.model).toBe('V5');
    const disallowed = new SunoGenerateForm();
    applyRememberedSunoModel(disallowed, 'user-a', ['V4']);
    expect(disallowed.values.model).toBeNull();
    clearSunoGenerateFormsForUser('user-a');
    expect(getSunoGenerateForm('user-a', 'track')).not.toBe(departing);
    expect(getSunoGenerateForm('user-b', 'track')).toBe(other);
  });
});
