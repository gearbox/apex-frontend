import { ApiRequestError } from '$lib/api/errors';
import {
  ACCEPTED_AUDIO_EXTENSIONS,
  ACCEPTED_AUDIO_TYPES,
  MAX_UPLOAD_BYTES_BY_KIND,
} from '$lib/utils/constants';
import * as m from '$paraglide/messages';

type AudioFileProblem = 'too_large' | 'not_audio';

/** A quick client-side check; the upload service remains authoritative about the bytes. */
export function audioFileProblem(file: File): AudioFileProblem | null {
  if (file.size > MAX_UPLOAD_BYTES_BY_KIND.audio) return 'too_large';

  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  const knownExtension = (ACCEPTED_AUDIO_EXTENSIONS as readonly string[]).includes(extension);
  const knownMime = (ACCEPTED_AUDIO_TYPES as readonly string[]).includes(file.type.toLowerCase());
  return knownExtension || knownMime ? null : 'not_audio';
}

function errorFields(error: unknown): {
  code: string | null;
  message: string | null;
  status: number | null;
  detail: unknown;
} {
  if (error instanceof ApiRequestError) {
    return {
      code: error.error,
      message: error.message,
      status: error.status_code,
      detail: error.detail,
    };
  }
  if (typeof error !== 'object' || error === null) {
    return { code: null, message: null, status: null, detail: null };
  }
  const value = error as Record<string, unknown>;
  return {
    code: typeof value.error === 'string' ? value.error : null,
    message: typeof value.message === 'string' ? value.message : null,
    status: typeof value.status_code === 'number' ? value.status_code : null,
    detail: value.detail,
  };
}

function durationBounds(detail: unknown): { min: string; max: string } {
  const bounds = typeof detail === 'object' && detail !== null ? detail : {};
  const value = bounds as Record<string, unknown>;
  const min = typeof value.min_seconds === 'number' ? value.min_seconds : 5;
  const max = typeof value.max_seconds === 'number' ? value.max_seconds : 900;
  return { min: String(min), max: String(max) };
}

export function audioUploadError(error: unknown): string {
  const { code, message, status, detail } = errorFields(error);
  if (status === 428) return '';
  switch (code) {
    case 'file_too_large':
      return message || m.studio_audio_too_large();
    case 'audio_format_not_supported':
      return m.audio_upload_format();
    case 'audio_has_video':
      return m.audio_upload_has_video();
    case 'invalid_audio':
      return m.audio_upload_invalid();
    case 'audio_codec_not_supported':
      return m.audio_upload_codec();
    case 'audio_duration_out_of_range':
      return m.audio_upload_duration(durationBounds(detail));
    default:
      return m.audio_upload_error();
  }
}
