import { describe, expect, it } from 'vitest';
import { detailChunksForWindow, msToPx, pxToMs, visibleTimelineWindow } from './viewport';

describe('timeline viewport mapping', () => {
  it('maps milliseconds to pixels and back at every zoom level', () => {
    for (const zoom of [1, 2, 4, 8, 16] as const) {
      const px = msToPx(91_250, 240_000, 800, zoom);
      expect(pxToMs(px, 240_000, 800, zoom)).toBeCloseTo(91_250, 8);
    }
  });

  it('finds the half-open window and only the touched 60-second chunks', () => {
    expect(visibleTimelineWindow(400, 800, 240_000, 800, 2)).toEqual({
      startMs: 60_000,
      endMs: 180_000,
    });
    expect(detailChunksForWindow(60_000, 180_000, 240_000)).toEqual([1, 2]);
    expect(detailChunksForWindow(60_000, 60_000, 240_000)).toEqual([]);
    expect(detailChunksForWindow(59_999, 60_000, 240_000)).toEqual([0]);
    expect(detailChunksForWindow(239_000, 240_000, 240_000)).toEqual([3]);
  });
});
