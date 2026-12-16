import { describe, expect, it } from 'vitest';
import { initialCrop, isFullSquare, panCrop, toSourceRect, zoomCrop } from './cropMath';

describe('square artwork crop math', () => {
  it('starts at the largest centered square', () => {
    expect(initialCrop(2400, 1600)).toEqual({ x: 400, y: 0, size: 1600 });
    expect(initialCrop(1200, 1200)).toEqual({ x: 0, y: 0, size: 1200 });
  });

  it('clamps pan and zoom to the image and keeps an 800 pixel source square', () => {
    const start = initialCrop(3200, 2400);
    const moved = panCrop(start, -5000, 5000, 3200, 2400);
    expect(moved).toEqual({ x: 0, y: 0, size: 2400 });
    const close = zoomCrop(start, 8, { x: 2000, y: 1200 }, 3200, 2400);
    expect(close.size).toBe(800);
    expect(close.x).toBeGreaterThanOrEqual(0);
    expect(close.y).toBeGreaterThanOrEqual(0);
    expect(close.x + close.size).toBeLessThanOrEqual(3200);
    expect(close.y + close.size).toBeLessThanOrEqual(2400);
  });

  it('converts a bounded crop to integer source pixels and detects only a full square', () => {
    const crop = panCrop({ x: 20.9, y: 30.2, size: 900.8 }, 10, -50, 1000, 1000);
    const rect = toSourceRect(crop);
    expect(Object.values(rect).every(Number.isInteger)).toBe(true);
    expect(rect.x + rect.width).toBeLessThanOrEqual(1000);
    expect(rect.y + rect.height).toBeLessThanOrEqual(1000);
    expect(isFullSquare(initialCrop(1000, 1000), 1000, 1000)).toBe(true);
    expect(isFullSquare(panCrop(initialCrop(1400, 1000), 1, 0, 1400, 1000), 1400, 1000)).toBe(
      false,
    );
    expect(isFullSquare(initialCrop(1200, 1000), 1200, 1000)).toBe(false);
  });
});
