import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '$lib/api/errors';
import type { components } from '$lib/api/types';
import { makeTrackAudio } from '../../mocks/factories/studio';
import * as m from '$paraglide/messages';
import {
  sunoCoverAudios,
  sunoCoverAudioGone,
  sunoCoverError,
  sunoCoverStoredUpload,
} from './sunoCover';

const owner = { kind: 'track' as const, projectId: 'project-a', trackId: 'track-a' };

function apiError(error: string, status_code: number, detail?: unknown) {
  return new ApiRequestError({
    error,
    message: 'Request failed',
    status_code,
    detail,
  });
}

describe('Suno cover helpers', () => {
  it('lists Suno versions current first', () => {
    const otherProvider = makeTrackAudio({
      id: 'other-provider',
      version_number: 8,
      origin: 'suno',
      external: { provider: 'suno', ref: 'other' },
    }) as unknown as components['schemas']['TrackAudioOut'];
    otherProvider.external = { provider: 'other' as 'suno', ref: 'other' };
    const rows = [
      makeTrackAudio({
        id: 'suno-2',
        version_number: 2,
        origin: 'suno',
        external: { provider: 'suno', ref: 'two' },
      }),
      makeTrackAudio({ id: 'upload-9', version_number: 9 }),
      otherProvider,
      makeTrackAudio({
        id: 'suno-5',
        version_number: 5,
        origin: 'suno',
        external: { provider: 'suno', ref: 'five' },
      }),
      makeTrackAudio({
        id: 'suno-current',
        version_number: 1,
        is_current: true,
        origin: 'suno',
        external: { provider: 'suno', ref: 'current' },
      }),
      makeTrackAudio({
        id: 'suno-no-external',
        version_number: 10,
        origin: 'suno',
        external: null,
      }),
    ];

    expect(sunoCoverAudios(rows).map((audio) => audio.id)).toEqual([
      'suno-current',
      'suno-5',
      'suno-2',
    ]);
  });

  type CoverErrorCase = {
    name: string;
    error: unknown;
    message: string;
    cropAsset?: string | null;
    close?: boolean;
    needsCrop?: boolean;
  };
  const errorCases: CoverErrorCase[] = [
    {
      name: 'request cancellation',
      error: new DOMException('Cancelled', 'AbortError'),
      message: '',
    },
    {
      name: 'suno cover unavailable',
      error: apiError('suno_cover_unavailable', 422),
      message: m.studio_suno_cover_unavailable(),
    },
    {
      name: 'non-square refusal with asset',
      error: apiError('artwork_not_eligible', 422, { reason: 'not_square', asset: 'upload:cover' }),
      message: m.studio_suno_cover_needs_crop(),
      cropAsset: 'upload:cover',
      needsCrop: true,
    },
    {
      name: 'format refusal without asset',
      error: apiError('artwork_not_eligible', 422, { reason: 'format_not_accepted' }),
      message: m.studio_suno_cover_needs_crop_library(),
      needsCrop: true,
    },
    {
      name: 'too-small refusal with dimensions',
      error: apiError('artwork_not_eligible', 422, {
        reason: 'too_small',
        width: 640,
        height: 640,
      }),
      message: m.studio_suno_cover_too_small({ width: '640', height: '640' }),
    },
    {
      name: 'too-small refusal without dimensions',
      error: apiError('artwork_not_eligible', 422, { reason: 'too_small', width: 640 }),
      message: `${m.studio_artwork_dimensions_unknown()} ${m.studio_artwork_saved_to_library()}`,
    },
    {
      name: 'unknown dimensions refusal',
      error: apiError('artwork_not_eligible', 422, { reason: 'dimensions_unknown' }),
      message: `${m.studio_artwork_dimensions_unknown()} ${m.studio_artwork_saved_to_library()}`,
    },
    {
      name: 'unlisted artwork reason uses artwork message plus saved note',
      error: apiError('artwork_not_eligible', 422, { reason: 'some_future_reason' }),
      message: `${m.studio_artwork_library_ineligible()} ${m.studio_artwork_saved_to_library()}`,
    },
    {
      name: 'library asset ineligible',
      error: apiError('asset_not_eligible', 422, { reason: 'media_kind_not_accepted' }),
      message: `${m.studio_artwork_library_media_kind()} ${m.studio_artwork_saved_to_library()}`,
    },
    {
      name: 'library asset missing',
      error: apiError('asset_not_found', 404),
      message: m.studio_artwork_asset_missing(),
    },
    {
      name: 'audio version missing',
      error: apiError('audio_version_not_found', 404),
      message: m.studio_suno_cover_audio_gone(),
    },
    {
      name: 'audio no longer from Suno',
      error: apiError('audio_not_from_suno', 409),
      message: m.studio_suno_cover_audio_gone(),
    },
    {
      name: 'upload too large',
      error: apiError('file_too_large', 413),
      message: m.studio_suno_cover_too_large(),
    },
    {
      name: 'invalid image payload',
      error: apiError('validation_error', 400),
      message: m.studio_suno_cover_unreadable(),
    },
    {
      name: 'media service unavailable',
      error: apiError('service_unavailable', 503),
      message: m.studio_artwork_save_error(),
    },
    {
      name: 'track not found',
      error: apiError('not_found', 404),
      message: m.studio_track_not_found(),
      close: true,
    },
    {
      name: 'Suno connection failure fallback',
      error: apiError('suno_reauth_required', 409),
      message: m.suno_status_reauth(),
    },
  ];
  it.each(errorCases)(
    '$name',
    ({ error, message, cropAsset = null, close = false, needsCrop = false }) => {
      expect(sunoCoverError(error, owner)).toEqual({ message, cropAsset, close, needsCrop });
    },
  );

  it('file_too_large never uses the audio upload message', () => {
    expect(sunoCoverError(apiError('file_too_large', 413), owner).message).toBe(
      m.studio_suno_cover_too_large(),
    );
    expect(sunoCoverError(apiError('file_too_large', 413), owner).message).not.toBe(
      m.studio_audio_too_large(),
    );
  });

  it('stored upload codes are exact', () => {
    expect(sunoCoverStoredUpload(apiError('artwork_not_eligible', 422))).toBe(true);
    expect(sunoCoverStoredUpload(apiError('asset_not_eligible', 422))).toBe(true);
    expect(sunoCoverStoredUpload(apiError('suno_cover_unavailable', 422))).toBe(false);
    expect(sunoCoverStoredUpload(apiError('file_too_large', 413))).toBe(false);
    expect(sunoCoverStoredUpload(new Error('unknown'))).toBe(false);
  });

  it('audio gone codes are exact', () => {
    expect(sunoCoverAudioGone(apiError('audio_version_not_found', 404))).toBe(true);
    expect(sunoCoverAudioGone(apiError('audio_not_from_suno', 409))).toBe(true);
    expect(sunoCoverAudioGone(apiError('not_found', 404))).toBe(false);
    expect(sunoCoverAudioGone(new Error('unknown'))).toBe(false);
  });
});
