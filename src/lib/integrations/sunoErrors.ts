import { get } from 'svelte/store';
import { getLocale } from '$paraglide/runtime';
import { ApiRequestError } from '$lib/api/errors';
import { isRequestCancellation } from '$lib/api/client';
import { appDisplayName } from '$lib/stores/product';
import { audioActionError, importError, validationIssues } from '$lib/studio/formErrors';
import { audioUploadError } from '$lib/studio/audioUpload';
import type { SunoImportOut } from '$lib/queries/sunoLink';
import type { SunoReturnOutcome } from './sunoReturn';
import * as m from '$paraglide/messages';

export function sunoReturnToast(outcome: SunoReturnOutcome): {
  type: 'success' | 'error' | 'info';
  message: string;
} {
  if (outcome.kind === 'connected')
    return outcome.generateDenied
      ? { type: 'info', message: m.suno_connected_generate_denied() }
      : { type: 'success', message: m.suno_connected() };
  switch (outcome.code) {
    case 'access_denied':
      return { type: 'info', message: m.suno_error_access_denied() };
    case 'suno_scope_denied':
      return { type: 'error', message: m.suno_error_scope_denied() };
    case 'invalid_state':
      return { type: 'error', message: m.suno_error_invalid_state() };
    case 'binding_mismatch':
      return { type: 'error', message: m.suno_error_binding_mismatch() };
    case 'account_inactive':
      return { type: 'error', message: m.suno_error_account_inactive() };
    default:
      return { type: 'error', message: m.suno_error_connect_failed() };
  }
}
function codeOf(error: unknown): string {
  return typeof error === 'object' &&
    error !== null &&
    typeof Reflect.get(error, 'error') === 'string'
    ? Reflect.get(error, 'error')
    : '';
}
export function sunoErrorMessage(error: unknown): string {
  if (
    error == null ||
    isRequestCancellation(error) ||
    (error instanceof ApiRequestError && error.status_code === 428)
  )
    return '';
  const code = codeOf(error);
  switch (code) {
    case 'suno_not_connected':
      return m.suno_error_not_connected();
    case 'suno_reauth_required':
      return m.suno_status_reauth();
    case 'suno_access_not_enabled':
      return m.suno_access_not_enabled();
    case 'suno_song_not_found':
      return m.suno_error_song_not_found();
    case 'invalid_suno_song_id':
      return m.suno_error_invalid_song_id();
    case 'suno_song_not_ready':
      return m.suno_error_song_not_ready();
    case 'suno_song_has_no_lyrics':
      return m.suno_error_song_no_lyrics();
    case 'suno_download_not_allowed':
      return m.suno_error_download_not_allowed();
    case 'suno_insufficient_credits':
      return m.suno_error_insufficient_credits();
    case 'suno_rate_limited':
      return m.suno_rate_limited({
        minutes: String(
          Math.max(
            1,
            Math.ceil(
              (error instanceof ApiRequestError ? (error.retry_after_seconds ?? 60) : 60) / 60,
            ),
          ),
        ),
      });
    case 'suno_unavailable':
      return m.suno_unavailable();
    case 'suno_import_limit':
      return m.suno_error_import_limit({
        time: new Intl.DateTimeFormat(getLocale(), { hour: 'numeric', minute: '2-digit' }).format(
          Date.now() +
            (error instanceof ApiRequestError ? (error.retry_after_seconds ?? 3600) : 3600) * 1000,
        ),
      });
    case 'suno_timing_processing':
      return m.suno_error_timing_not_ready();
    case 'suno_timing_unavailable':
      return m.suno_error_timing_unavailable();
    case 'suno_timing_unmatched':
      return m.suno_timing_unmatched();
    case 'audio_has_no_lyrics':
      return m.suno_error_audio_no_lyrics();
    case 'audio_not_from_suno':
      return m.studio_audio_not_found();
    case 'invalid_cursor':
      return '';
    case 'suno_processing_timeout':
      return m.suno_import_timeout();
    case 'suno_import_stopped':
      return m.suno_import_stopped();
    case 'suno_download_requires_credit':
      return m.suno_error_credit_again();
    case 'audio_version_limit_reached':
      return audioActionError(error);
    case 'audio_format_not_supported':
    case 'audio_has_video':
    case 'invalid_audio':
    case 'audio_codec_not_supported':
    case 'audio_duration_out_of_range':
      return audioUploadError(error);
    case 'file_too_large':
      return m.studio_audio_too_large();
    case 'import_invalid':
      return validationIssues(error).some((issue) => issue.code === 'language_required')
        ? m.suno_error_language_required()
        : importError(error);
    case 'invalid_return_to':
      return m.suno_error_connect_failed();
    default:
      if (error instanceof ApiRequestError) {
        return error.status_code >= 500
          ? m.suno_unavailable()
          : m.studio_versions_unknown_error({ code: error.error || String(error.status_code) });
      }
      return m.suno_error_network({ product: get(appDisplayName) });
  }
}
export function sunoImportErrorMessage(error: unknown): string {
  return sunoErrorMessage(error);
}
export function sunoTimingStatusLine(result: SunoImportOut): string | null {
  switch (result.timing_status) {
    case 'complete': {
      const timed = result.timing_counts?.lines_timed ?? 0;
      const total = timed + (result.timing_counts?.lines_untimed ?? 0);
      return m.suno_timing_complete({ timed: String(timed), total: String(total) });
    }
    case 'processing':
      return m.suno_timing_processing();
    case 'unavailable':
      return m.suno_timing_unavailable();
    case 'failed':
      return m.suno_timing_failed();
    case 'unmatched':
      return m.suno_timing_unmatched();
    case 'skipped':
      return null;
  }
}
export function sunoRetryable(error: unknown): boolean {
  if (error == null || isRequestCancellation(error)) return false;
  const code = codeOf(error);
  if (
    [
      'suno_processing_timeout',
      'suno_import_stopped',
      'suno_unavailable',
      'suno_rate_limited',
    ].includes(code)
  )
    return true;
  if (error instanceof ApiRequestError) return error.status_code >= 500;
  return error instanceof TypeError;
}
