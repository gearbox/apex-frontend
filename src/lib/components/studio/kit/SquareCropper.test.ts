import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import type { ArtworkBitmap } from '$lib/studio/artworkEncode';
import { initialCrop } from '$lib/studio/cropMath';
import SquareCropper from './SquareCropper.svelte';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('SquareCropper keyboard controls', () => {
  it('pans and zooms within bounds from its accessible application region', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '',
      fillRect: vi.fn(),
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    const bitmap = { width: 2000, height: 2000, close: vi.fn() } as unknown as ArtworkBitmap;
    const oncrop = vi.fn();
    render(SquareCropper, {
      props: { bitmap, alt: 'Track art for Song', crop: initialCrop(2000, 2000), oncrop },
    });
    const region = screen.getByRole('application', { name: /Arrow keys pan/ });
    expect(screen.getByLabelText('Zoom')).toBeTruthy();
    await fireEvent.keyDown(region, { key: '+' });
    expect(oncrop).toHaveBeenLastCalledWith(expect.objectContaining({ size: expect.any(Number) }));
    const zoomed = oncrop.mock.lastCall?.[0] as { x: number; y: number; size: number };
    expect(zoomed.size).toBeLessThan(2000);
    await fireEvent.keyDown(region, { key: 'ArrowLeft', shiftKey: true });
    const panned = oncrop.mock.lastCall?.[0] as { x: number; y: number; size: number };
    expect(panned.x).toBeGreaterThanOrEqual(0);
    expect(panned.x + panned.size).toBeLessThanOrEqual(2000);
  });
});
