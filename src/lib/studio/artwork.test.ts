import { describe, expect, it } from 'vitest';
import { artworkChip, artworkFit, isDistributionReady } from './artwork';

describe('artwork eligibility', () => {
  it.each([
    [{ width: null, height: 1000, content_type: 'image/jpeg' }, 'unknown'],
    [{ width: 799, height: 799, content_type: 'image/jpeg' }, 'too_small'],
    [{ width: 800, height: 800, content_type: 'image/jpeg' }, 'ok'],
    [{ width: 1000, height: 999, content_type: 'image/jpeg' }, 'needs_crop'],
    [{ width: 1000, height: 1000, content_type: 'image/webp' }, 'needs_crop'],
    [{ width: 1000, height: 1000, content_type: 'image/png' }, 'ok'],
    [{ width: 3000, height: 3000, content_type: 'image/jpeg' }, 'ok'],
    [{ width: 799, height: 1000, content_type: 'image/webp' }, 'too_small'],
  ] as const)('classifies %o', (input, expected) => {
    expect(artworkFit(input)).toBe(expected);
  });

  it('uses the distribution edge threshold for previews and the server chip value for saved art', () => {
    expect(isDistributionReady(2999)).toBe(false);
    expect(isDistributionReady(3000)).toBe(true);
    expect(artworkChip({ source: 'track', asset: {} as never, distribution_ready: false })).toBe(
      'small',
    );
  });
});
