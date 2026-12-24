import { describe, expect, it } from 'vitest';
import { NAV_DESTINATIONS } from './destinations';

describe('navigation destinations', () => {
  it('keeps Studio active on projects and connected services by complete path segment', () => {
    const isActive = NAV_DESTINATIONS.studio.isActive;
    for (const pathname of ['/projects', '/projects/x', '/integrations']) {
      expect(isActive(new URL(pathname, 'https://example.test'))).toBe(true);
    }
    for (const pathname of ['/projectsx', '/profile']) {
      expect(isActive(new URL(pathname, 'https://example.test'))).toBe(false);
    }
  });

  it('keeps the Artists destination active across the cast section only', () => {
    const isActive = NAV_DESTINATIONS.artists.isActive;
    for (const pathname of ['/artists', '/artists/mira', '/cast', '/cast/mira']) {
      expect(isActive(new URL(pathname, 'https://example.test'))).toBe(true);
    }
    for (const pathname of ['/castle', '/projects']) {
      expect(isActive(new URL(pathname, 'https://example.test'))).toBe(false);
    }
  });
});
