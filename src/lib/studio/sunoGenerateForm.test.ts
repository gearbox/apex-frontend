import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SunoGenerateForm,
  applyRememberedSunoModel,
  buildGenerationBody,
  clearAllSunoGenerateFormsForTesting,
  clearSunoGenerateFormsForUser,
  effectiveVoice,
  getSunoGenerateForm,
  rememberSunoModel,
  type SunoGenerateSnapshot,
  type SunoVoiceChoice,
} from './sunoGenerateForm.svelte';

afterEach(() => {
  clearAllSunoGenerateFormsForTesting();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('Suno generation form', () => {
  it('builds contract-valid voice bodies for every choice and context', () => {
    const choices: SunoVoiceChoice[] = [
      { kind: 'artist' },
      { kind: 'none' },
      { kind: 'voice', id: 'artist-voice', name: 'Artist voice' },
      { kind: 'voice', id: 'picked-voice', name: 'Picked voice' },
    ];
    for (const instrumental of [false, true]) {
      for (const choice of choices) {
        for (const artistVoiceId of [null, 'artist-voice']) {
          for (const voicesAllowed of [false, true]) {
            for (const vocalGender of [null, 'male'] as const) {
              const snapshot: SunoGenerateSnapshot = {
                pair: { planVersionId: 'plan-id', lyricsVersionId: 'lyrics-id' },
                values: { model: 'V5', voice: choice, vocalGender },
                instrumental,
                artistVoiceId,
                voicesAllowed,
              };
              const effective = effectiveVoice(choice, { artistVoiceId, voicesAllowed });
              const body = buildGenerationBody(snapshot);
              expect(body).toMatchObject({
                plan_version_id: 'plan-id',
                lyrics_version_id: 'lyrics-id',
                model: 'V5',
              });
              if (instrumental) {
                expect(body).not.toHaveProperty('voice_id');
                expect(body).not.toHaveProperty('vocal_gender');
                continue;
              }
              if (!voicesAllowed) expect(typeof body.voice_id).not.toBe('string');
              if (effective.kind === 'artist') {
                expect(body).not.toHaveProperty('voice_id');
                expect(body).not.toHaveProperty('vocal_gender');
              } else if (effective.kind === 'voice') {
                expect(body.voice_id).toBe(effective.id);
                expect(body).not.toHaveProperty('vocal_gender');
              } else {
                if (artistVoiceId !== null) expect(body.voice_id).toBeNull();
                else expect(body).not.toHaveProperty('voice_id');
                if (vocalGender === null) expect(body).not.toHaveProperty('vocal_gender');
                else expect(body.vocal_gender).toBe(vocalGender);
              }
              expect(body.voice_id != null && body.vocal_gender !== undefined).toBe(false);
            }
          }
        }
      }
    }
  });

  it('normalizes the artist’s own picked voice to an omitted voice_id', () => {
    const body = buildGenerationBody({
      pair: { planVersionId: 'plan-id', lyricsVersionId: null },
      values: {
        model: null,
        voice: { kind: 'voice', id: 'artist-voice', name: 'Artist voice' },
        vocalGender: 'male',
      },
      instrumental: false,
      artistVoiceId: 'artist-voice',
      voicesAllowed: true,
    });
    expect(body).not.toHaveProperty('voice_id');
    expect(body).not.toHaveProperty('vocal_gender');
  });

  it('keeps the key when only a picked voice name changes and changes it for another voice', () => {
    const form = new SunoGenerateForm();
    const snapshot = (name: string, id = 'picked-voice'): SunoGenerateSnapshot => ({
      pair: { planVersionId: 'plan', lyricsVersionId: null },
      values: { model: null, voice: { kind: 'voice', id, name }, vocalGender: null },
      instrumental: false,
      artistVoiceId: null,
      voicesAllowed: true,
    });
    const firstBody = buildGenerationBody(snapshot('First name'));
    const firstKey = form.keyFor(firstBody);
    form.rememberRetryable(firstKey, firstBody);
    const renamedBody = buildGenerationBody(snapshot('Updated name'));
    expect(form.keyFor(renamedBody)).toBe(firstKey);
    const changedVoiceBody = buildGenerationBody(snapshot('Other voice', 'other-voice'));
    expect(form.keyFor(changedVoiceBody)).not.toBe(firstKey);
  });

  it('reuses a retry key only for the identical canonical body', () => {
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
