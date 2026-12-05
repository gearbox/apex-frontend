import { describe, expect, it } from 'vitest';
import { sunoGenerationErrorCodeValues } from '$lib/api/types';
import {
  sunoGenerateErrorMessage,
  sunoGenerationFailureAction,
  sunoGenerationFailureMessage,
} from './sunoGenerationErrors';
import { makeSunoGeneration } from '../../mocks/factories/studio';

describe('Suno generation errors', () => {
  it.each([
    ['idempotency_key_required', 'Something went wrong'],
    ['idempotency_conflict', 'Something went wrong'],
    ['suno_generation_limit', 'generate'],
    ['suno_generation_busy', 'already running'],
    ['suno_song_limit_reached', '100'],
    ['suno_fields_over_limit', 'Too long'],
    ['suno_lyrics_required', 'lyrics'],
    ['suno_voice_and_vocal_gender', 'voice'],
    ['suno_vocals_on_instrumental', 'instrumental'],
    ['plan_required', 'plan'],
    ['lyrics_incompatible_with_plan', 'changed'],
    ['not_found', 'changed'],
  ])('maps request error %s', (code, fragment) => {
    expect(
      sunoGenerateErrorMessage({ error: code, detail: { fields: ['style'], limit: 100 } }),
    ).toContain(fragment);
  });

  it('leaves scope-required text to the Allow generating state', () => {
    expect(sunoGenerateErrorMessage({ error: 'suno_scope_required' })).toBe('');
  });

  it('has readable copy for every generation error code', () => {
    for (const error_code of sunoGenerationErrorCodeValues) {
      expect(sunoGenerationFailureMessage(makeSunoGeneration({ error_code }))).not.toBe('');
    }
    expect(
      sunoGenerationFailureMessage(
        makeSunoGeneration({ error_code: 'suno_request_refused', detail: { suno_code: 'MOCK' } }),
      ),
    ).toContain('MOCK');
  });

  it.each([
    ['suno_not_connected', 'reconnect'],
    ['suno_reauth_required', 'reconnect'],
    ['suno_scope_required', 'allow_generating'],
    ['suno_generation_timeout', 'try_keeping'],
    ['suno_generation_failed', null],
  ] as const)('maps action for %s', (code, action) => {
    expect(sunoGenerationFailureAction(code)).toBe(action);
  });

  it('maps an action for every generation error code', () => {
    const actions = new Map<string, string>([
      ['suno_not_connected', 'reconnect'],
      ['suno_reauth_required', 'reconnect'],
      ['suno_scope_required', 'allow_generating'],
      ['suno_generation_timeout', 'try_keeping'],
      ['suno_voice_not_found', 'choose_voice'],
    ]);
    for (const code of sunoGenerationErrorCodeValues) {
      expect(sunoGenerationFailureAction(code)).toBe(actions.get(code) ?? null);
    }
    expect(sunoGenerationFailureAction(null)).toBeNull();
  });

  it('uses artist-specific copy only for the artist voice source', () => {
    expect(
      sunoGenerationFailureMessage(
        makeSunoGeneration({ error_code: 'suno_voice_not_found', voice_source: 'artist' }),
      ),
    ).toContain('artist');
    expect(
      sunoGenerationFailureMessage(
        makeSunoGeneration({ error_code: 'suno_voice_not_found', voice_source: 'request' }),
      ),
    ).toContain('Choose another one');
  });
});
