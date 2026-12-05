import { getLocale } from '$paraglide/runtime';
import type { components } from '$lib/api/types';
import type { SunoImportOut } from '$lib/queries/sunoLink';
import { sunoErrorMessage, sunoTimingStatusLine } from './sunoErrors';
import * as m from '$paraglide/messages';

type SunoGeneration = components['schemas']['SunoGenerationOut'];
type SunoGenerationErrorCode = components['schemas']['SunoGenerationErrorCode'];

function errorCode(error: unknown): string {
  return typeof error === 'object' &&
    error !== null &&
    typeof Reflect.get(error, 'error') === 'string'
    ? Reflect.get(error, 'error')
    : '';
}

function errorDetail(error: unknown): Record<string, unknown> {
  const detail = typeof error === 'object' && error !== null ? Reflect.get(error, 'detail') : null;
  return typeof detail === 'object' && detail !== null ? (detail as Record<string, unknown>) : {};
}

function retryAfter(error: unknown, fallback: number): number {
  const value =
    typeof error === 'object' && error !== null ? Reflect.get(error, 'retry_after_seconds') : null;
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function localTimeAfter(seconds: number): string {
  return new Intl.DateTimeFormat(getLocale(), { hour: 'numeric', minute: '2-digit' }).format(
    Date.now() + seconds * 1000,
  );
}

const fieldLabels: Record<string, () => string> = {
  title: () => m.suno_generate_field_title(),
  style: () => m.suno_generate_field_style(),
  exclude: () => m.suno_generate_field_exclude(),
  lyrics: () => m.suno_generate_field_lyrics(),
};

export function sunoGenerateErrorMessage(error: unknown): string {
  const code = errorCode(error);
  const detail = errorDetail(error);
  switch (code) {
    case 'idempotency_key_required':
    case 'idempotency_conflict':
      return m.suno_generate_internal();
    case 'suno_scope_required':
      return '';
    case 'suno_generation_limit':
      return m.suno_generate_limit({ time: localTimeAfter(retryAfter(error, 3600)) });
    case 'suno_generation_busy':
      return m.suno_generate_busy();
    case 'suno_song_limit_reached':
      return m.suno_generate_song_limit({
        limit: String(typeof detail.limit === 'number' ? detail.limit : 100),
      });
    case 'suno_fields_over_limit': {
      const fields = Array.isArray(detail.fields)
        ? detail.fields
            .filter((field): field is string => typeof field === 'string')
            .map((field) => fieldLabels[field]?.() ?? field)
            .join(', ')
        : '';
      return m.suno_generate_fields({ fields });
    }
    case 'suno_lyrics_required':
      return m.suno_generate_lyrics_required();
    case 'suno_voice_and_vocal_gender':
      return m.suno_generate_voice_gender();
    case 'suno_vocals_on_instrumental':
      return m.suno_generate_instrumental_vocals();
    case 'plan_required':
      return m.suno_generate_plan_required();
    case 'lyrics_incompatible_with_plan':
    case 'not_found':
      return m.suno_generate_pair_changed();
    default:
      return sunoErrorMessage(error);
  }
}

export function sunoGenerationFailureMessage(
  generation: Pick<SunoGeneration, 'error_code' | 'detail'> & {
    voice_source?: SunoGeneration['voice_source'];
  },
): string {
  switch (generation.error_code) {
    case 'suno_insufficient_credits':
      return m.suno_generation_error_insufficient_credits();
    case 'suno_feature_not_on_plan':
      return m.suno_generation_error_feature_plan();
    case 'suno_model_not_allowed':
      return m.suno_generation_error_model_not_allowed();
    case 'suno_voice_not_found':
      return generation.voice_source === 'artist'
        ? m.suno_generation_error_voice_not_found_artist()
        : m.suno_generation_error_voice_not_found();
    case 'suno_voice_not_ready':
      return m.suno_generation_error_voice_not_ready();
    case 'suno_request_refused':
      return m.suno_generation_error_request_refused({
        suffix: generation.detail?.suno_code ? ` (${generation.detail.suno_code})` : '',
      });
    case 'suno_rate_limited':
      return m.suno_generation_error_rate_limited();
    case 'suno_unavailable':
      return m.suno_generation_error_unavailable();
    case 'suno_reauth_required':
      return m.suno_status_reauth();
    case 'suno_not_connected':
      return m.suno_generation_error_not_connected();
    case 'suno_scope_required':
      return m.suno_generation_error_scope_required();
    case 'suno_generation_failed':
      return m.suno_generation_error_failed();
    case 'suno_generation_timeout':
      return m.suno_generation_error_timeout();
    case 'internal_error':
    case null:
      return m.suno_generation_error_internal();
  }
}

export function sunoGenerationFailureAction(
  code: SunoGenerationErrorCode | null,
): 'reconnect' | 'allow_generating' | 'try_keeping' | 'choose_voice' | null {
  if (code === 'suno_not_connected' || code === 'suno_reauth_required') return 'reconnect';
  if (code === 'suno_scope_required') return 'allow_generating';
  if (code === 'suno_generation_timeout') return 'try_keeping';
  if (code === 'suno_voice_not_found') return 'choose_voice';
  return null;
}

export function sunoKeepResultLines(result: SunoImportOut): string[] {
  return [
    sunoTimingStatusLine(result),
    result.documents_missing ? m.suno_keep_documents_missing() : null,
  ].filter((line): line is string => Boolean(line));
}
