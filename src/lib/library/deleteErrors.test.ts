import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '$lib/api/errors';
import * as m from '$paraglide/messages';
import { assetDeleteError, bulkHeldCount } from './deleteErrors';

describe('library held asset delete messages', () => {
  it('sums holder counts and defaults missing holder details to one', () => {
    expect(
      assetDeleteError(
        new ApiRequestError({
          error: 'asset_held',
          message: 'held',
          status_code: 409,
          detail: { holders: [{ count: 2 }, { count: 3 }] },
        }),
      ),
    ).toBe(m.library_asset_held({ count: '5' }));
    expect(
      assetDeleteError(
        new ApiRequestError({ error: 'asset_held', message: 'held', status_code: 409 }),
      ),
    ).toBe(m.library_asset_held({ count: '1' }));
  });

  it('counts failed bulk items whose server error is asset_held', () => {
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

  it('uses artwork-specific copy for track and project artwork holders', () => {
    for (const kind of ['studio.track_artwork', 'studio.project_artwork']) {
      expect(
        assetDeleteError(
          new ApiRequestError({
            error: 'asset_held',
            message: 'held',
            status_code: 409,
            detail: { holders: [{ kind, count: 1 }] },
          }),
        ),
      ).toBe(m.library_artwork_held());
    }
    expect(
      assetDeleteError(
        new ApiRequestError({
          error: 'asset_held',
          message: 'held',
          status_code: 409,
          detail: { holders: [{ kind: 'studio.track_audio', count: 1 }] },
        }),
      ),
    ).toBe(m.library_asset_held({ count: '1' }));
  });

  it('uses the generic message for unknown underscore holder kinds', () => {
    expect(
      assetDeleteError(
        new ApiRequestError({
          error: 'asset_held',
          message: 'held',
          status_code: 409,
          detail: { holders: [{ kind: ['studio_track', 'artwork'].join('_'), count: 1 }] },
        }),
      ),
    ).toBe(m.library_asset_held({ count: '1' }));
  });
});
