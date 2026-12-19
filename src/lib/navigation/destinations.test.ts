import { describe, expect, it } from 'vitest';
import { NAV_DESTINATIONS } from './destinations';

describe('navigation destinations', () => {
  it('keeps the Artists destination active across the cast section only', () => {
    const isActive = NAV_DESTINATIONS.artists.isActive;
    for (const pathname of ['/app/artists', '/app/artists/mira', '/app/cast', '/app/cast/mira']) {
      expect(isActive(new URL(pathname, 'https://example.test'))).toBe(true);
    }
    for (const pathname of ['/app/castle', '/app/studio']) {
      expect(isActive(new URL(pathname, 'https://example.test'))).toBe(false);
    }
  });
});
