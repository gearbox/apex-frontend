import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '$lib/api/errors';
import { assetDeleteError, bulkHeldCount, castHeldCount } from './deleteErrors';
import * as m from '$paraglide/messages';

function held(holders: Array<{ kind: string; count: number }>): ApiRequestError {
  return new ApiRequestError({
    error: 'asset_held',
    message: 'held',
    status_code: 409,
    detail: { holders },
  });
}

describe('asset delete errors', () => {
  it('sums generic holder counts and defaults missing details to one', () => {
    expect(
      assetDeleteError(
        held([
          { kind: 'studio.track_audio', count: 2 },
          { kind: 'studio.audio_version', count: 3 },
        ]),
      ),
    ).toBe(m.library_asset_held({ count: '5' }));
    expect(
      assetDeleteError(
        new ApiRequestError({ error: 'asset_held', message: 'held', status_code: 409 }),
      ),
    ).toBe(m.library_asset_held({ count: '1' }));
  });

  it('names cast holders and sums cast reference counts', () => {
    const error = held([
      { kind: 'studio.cast_reference', count: 2 },
      { kind: 'studio.cast_reference', count: 1 },
      { kind: 'studio.track_audio', count: 4 },
    ]);
    expect(castHeldCount(error.detail)).toBe(3);
    expect(assetDeleteError(error)).toBe(m.library_cast_held({ count: '3' }));
  });

  it('counts held items in a partial bulk failure', () => {
    expect(
      bulkHeldCount(
        new ApiRequestError({
          error: 'bulk_partial_failure',
          message: 'partial',
          status_code: 201,
          extra: { failed_errors: { 'upload:a': 'asset_held', 'upload:b': 'asset_held' } },
        }),
      ),
    ).toBe(2);
  });

  it('keeps the generic Studio message for non-artwork, non-cast holders', () => {
    expect(assetDeleteError(held([{ kind: 'studio.track_audio', count: 1 }]))).toBe(
      m.library_asset_held({ count: '1' }),
    );
  });

  it('keeps artwork first when artwork and cast both hold an image', () => {
    expect(
      assetDeleteError(
        held([
          { kind: 'studio.cast_reference', count: 2 },
          { kind: 'studio.track_artwork', count: 1 },
        ]),
      ),
    ).toBe(m.library_artwork_held());
  });
});
