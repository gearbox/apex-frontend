import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '$lib/api/errors';
import {
  sunoErrorMessage,
  sunoImportErrorMessage,
  sunoRetryable,
  sunoReturnToast,
  sunoTimingStatusLine,
} from './sunoErrors';
import type { SunoImportOut } from '$lib/queries/sunoLink';
import * as m from '$paraglide/messages';

describe('Suno messages', () => {
  it('maps return outcomes', () => {
    expect(sunoReturnToast({ kind: 'connected', generateDenied: false })).toEqual({
      type: 'success',
      message: 'Suno connected.',
    });
    expect(sunoReturnToast({ kind: 'connected', generateDenied: true }).type).toBe('info');
    expect(sunoReturnToast({ kind: 'error', code: 'binding_mismatch' }).message).toContain(
      'same browser',
    );
  });
  it('maps API errors without echoing server messages', () => {
    const error = new ApiRequestError({
      error: 'suno_not_connected',
      message: 'private server text',
      status_code: 409,
    });
    expect(sunoErrorMessage(error)).toBe('Connect Suno first.');
    expect(
      sunoErrorMessage(
        new ApiRequestError({ error: 'legal_required', message: '', status_code: 428 }),
      ),
    ).toBe('');
    expect(
      sunoRetryable(
        new ApiRequestError({ error: 'suno_unavailable', message: '', status_code: 503 }),
      ),
    ).toBe(true);
  });
  it('distinguishes unrelated client errors from Suno service failures', () => {
    expect(
      sunoErrorMessage(new ApiRequestError({ error: 'not_found', message: '', status_code: 404 })),
    ).toBe(m.studio_versions_unknown_error({ code: 'not_found' }));
    expect(
      sunoErrorMessage(
        new ApiRequestError({ error: 'upstream_failure', message: '', status_code: 502 }),
      ),
    ).toBe(m.suno_unavailable());
  });
  it('maps timing results', () => {
    const result = {
      timing_status: 'complete',
      timing_counts: { lines_timed: 3, lines_untimed: 1, words_dropped: 0 },
    } as SunoImportOut;
    expect(sunoTimingStatusLine(result)).toContain('3 of 4');
    expect(sunoTimingStatusLine({ ...result, timing_status: 'skipped' })).toBeNull();
  });
  it.each([
    ['suno_not_connected', m.suno_error_not_connected],
    ['suno_reauth_required', m.suno_status_reauth],
    ['suno_access_not_enabled', m.suno_access_not_enabled],
    ['suno_song_not_found', m.suno_error_song_not_found],
    ['invalid_suno_song_id', m.suno_error_invalid_song_id],
    ['suno_song_not_ready', m.suno_error_song_not_ready],
    ['suno_song_has_no_lyrics', m.suno_error_song_no_lyrics],
    ['suno_download_not_allowed', m.suno_error_download_not_allowed],
    ['suno_insufficient_credits', m.suno_error_insufficient_credits],
    ['suno_unavailable', m.suno_unavailable],
    ['suno_timing_processing', m.suno_error_timing_not_ready],
    ['suno_timing_unavailable', m.suno_error_timing_unavailable],
    ['suno_timing_unmatched', m.suno_timing_unmatched],
    ['audio_has_no_lyrics', m.suno_error_audio_no_lyrics],
    ['audio_not_from_suno', m.studio_audio_not_found],
    ['invalid_return_to', m.suno_error_connect_failed],
    ['suno_processing_timeout', m.suno_import_timeout],
    ['suno_import_stopped', m.suno_import_stopped],
    ['suno_download_requires_credit', m.suno_error_credit_again],
  ])('maps %s without displaying server text', (code, message) => {
    const error = new ApiRequestError({
      error: code,
      message: 'private server text',
      status_code: 409,
    });
    expect(sunoErrorMessage(error)).toBe(message());
    expect(sunoImportErrorMessage(error)).toBe(message());
  });
  it.each([
    ['processing', m.suno_timing_processing],
    ['unavailable', m.suno_timing_unavailable],
    ['failed', m.suno_timing_failed],
    ['unmatched', m.suno_timing_unmatched],
  ] as const)('maps the %s timing status', (status, message) => {
    expect(sunoTimingStatusLine({ timing_status: status } as SunoImportOut)).toBe(message());
  });
});
