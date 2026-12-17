import type { components } from '$lib/api/types';
import { isRequestCancellation } from '$lib/api/client';
import { ApiRequestError } from '$lib/api/errors';
import { sunoErrorMessage } from '$lib/integrations/sunoErrors';
import { artworkError, detailObject } from './formErrors';
import type { ArtworkOwner } from './artwork';
import * as m from '$paraglide/messages';

type TrackAudio = components['schemas']['TrackAudioOut'];

/** Suno versions of a track: current first, then newest first. */
export function sunoCoverAudios(rows: readonly TrackAudio[]): TrackAudio[] {
  return rows
    .filter((audio) => audio.origin === 'suno' && audio.external?.provider === 'suno')
    .slice()
    .sort(
      (left, right) =>
        Number(right.is_current) - Number(left.is_current) ||
        right.version_number - left.version_number,
    );
}

/** True when the server committed the imported image before failing. */
export function sunoCoverStoredUpload(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    ['artwork_not_eligible', 'asset_not_eligible'].includes(error.error)
  );
}

/** True when the audio version vanished or stopped being a Suno version. */
export function sunoCoverAudioGone(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    ['audio_version_not_found', 'audio_not_from_suno'].includes(error.error)
  );
}

interface SunoCoverErrorResult {
  message: string;
  cropAsset: string | null;
  close: boolean;
  needsCrop: boolean;
}

function result(
  message: string,
  cropAsset: string | null = null,
  close = false,
  needsCrop = false,
): SunoCoverErrorResult {
  return { message, cropAsset, close, needsCrop };
}

function savedToLibrary(message: string): string {
  return `${message} ${m.studio_artwork_saved_to_library()}`;
}

/** Map Suno cover import errors before the broader song-import mapper can claim them. */
export function sunoCoverError(error: unknown, owner: ArtworkOwner): SunoCoverErrorResult {
  if (error == null || isRequestCancellation(error)) return result('');

  const apiError = error instanceof ApiRequestError ? error : null;
  const code = apiError?.error;
  const detail = detailObject(error);

  if (code === 'suno_cover_unavailable') return result(m.studio_suno_cover_unavailable());

  if (code === 'artwork_not_eligible') {
    const reason = detail.reason;
    if (reason === 'not_square' || reason === 'format_not_accepted') {
      return typeof detail.asset === 'string' && detail.asset.length > 0
        ? result(m.studio_suno_cover_needs_crop(), detail.asset, false, true)
        : result(m.studio_suno_cover_needs_crop_library(), null, false, true);
    }
    if (reason === 'too_small') {
      if (typeof detail.width !== 'number' || typeof detail.height !== 'number') {
        return result(savedToLibrary(m.studio_artwork_dimensions_unknown()));
      }
      return result(
        m.studio_suno_cover_too_small({
          width: String(detail.width),
          height: String(detail.height),
        }),
      );
    }
    if (reason === 'dimensions_unknown')
      return result(savedToLibrary(m.studio_artwork_dimensions_unknown()));
    return result(savedToLibrary(artworkError(error, owner).message));
  }

  if (code === 'asset_not_eligible')
    return result(savedToLibrary(artworkError(error, owner).message));
  if (code === 'asset_not_found') return result(artworkError(error, owner).message);
  if (code === 'audio_version_not_found' || code === 'audio_not_from_suno')
    return result(m.studio_suno_cover_audio_gone());
  if (code === 'file_too_large') return result(m.studio_suno_cover_too_large());
  if (code === 'validation_error' && apiError?.status_code === 400)
    return result(m.studio_suno_cover_unreadable());
  if (code === 'service_unavailable') return result(m.studio_artwork_save_error());
  if (code === 'not_found') return result(artworkError(error, owner).message, null, true);

  return result(sunoErrorMessage(error));
}
