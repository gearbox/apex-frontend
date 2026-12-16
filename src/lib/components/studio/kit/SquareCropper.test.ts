import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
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
    const region = screen.getByRole('application', { name: 'Track art for Song' });
    expect(screen.getByLabelText('Zoom')).toBeTruthy();
    expect(region.getAttribute('aria-describedby')).toBeTruthy();
    expect(region.className).toContain('focus-visible:outline-2');
    await fireEvent.keyDown(region, { key: '+' });
    expect(oncrop).toHaveBeenLastCalledWith(expect.objectContaining({ size: expect.any(Number) }));
    const zoomed = oncrop.mock.lastCall?.[0] as { x: number; y: number; size: number };
    expect(zoomed.size).toBeLessThan(2000);
    await fireEvent.keyDown(region, { key: 'ArrowLeft', shiftKey: true });
    const panned = oncrop.mock.lastCall?.[0] as { x: number; y: number; size: number };
    expect(panned.x).toBeGreaterThanOrEqual(0);
    expect(panned.x + panned.size).toBeLessThanOrEqual(2000);
  });

  it('disabled ignores pointer, wheel, keys and the slider', async () => {
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '',
      fillRect: vi.fn(),
      drawImage,
    } as unknown as CanvasRenderingContext2D);
    const bitmap = { width: 2000, height: 2000, close: vi.fn() } as unknown as ArtworkBitmap;
    const oncrop = vi.fn();
    render(SquareCropper, {
      props: {
        bitmap,
        alt: 'Track art for Song',
        crop: initialCrop(2000, 2000),
        oncrop,
        disabled: true,
      },
    });
    const region = screen.getByRole('application', { name: 'Track art for Song' });
    const canvas = region.querySelector('canvas');
    expect(region.getAttribute('aria-disabled')).toBe('true');
    expect(region.getAttribute('tabindex')).toBe('0');
    const slider = screen.getByLabelText('Zoom') as HTMLInputElement;
    expect(slider.disabled).toBe(true);

    await fireEvent.pointerDown(canvas!, { pointerId: 1, clientX: 10, clientY: 10 });
    await fireEvent.pointerMove(canvas!, { pointerId: 1, clientX: 40, clientY: 40 });
    await fireEvent.wheel(canvas!, { deltaY: -1 });
    await fireEvent.keyDown(region, { key: 'ArrowRight' });
    await fireEvent.input(slider, { target: { value: '50' } });
    expect(oncrop).not.toHaveBeenCalled();
  });

  it('drops an active pointer gesture when disabled', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '',
      fillRect: vi.fn(),
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    const bitmap = { width: 2000, height: 2000, close: vi.fn() } as unknown as ArtworkBitmap;
    const oncrop = vi.fn();
    const props = { bitmap, alt: 'Track art for Song', crop: initialCrop(2000, 2000), oncrop };
    const view = render(SquareCropper, { props });
    const canvas = screen.getByRole('application').querySelector('canvas')!;
    Object.defineProperty(canvas, 'setPointerCapture', { configurable: true, value: vi.fn() });
    await fireEvent.pointerDown(canvas, { pointerId: 1, clientX: 10, clientY: 10 });
    await view.rerender({ ...props, disabled: true });
    await fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 40, clientY: 40 });
    await view.rerender(props);
    await fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 60, clientY: 60 });
    expect(oncrop).not.toHaveBeenCalled();
  });

  it('renders a sharp preview up to the 1200-pixel cap', async () => {
    let resize!: ResizeObserverCallback;
    class TestResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        resize = callback;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', TestResizeObserver);
    let cssWidth = 300;
    vi.stubGlobal('devicePixelRatio', 3);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '',
      fillRect: vi.fn(),
      drawImage: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    const bitmap = { width: 2000, height: 2000, close: vi.fn() } as unknown as ArtworkBitmap;
    render(SquareCropper, {
      props: { bitmap, alt: 'Track art for Song', crop: initialCrop(2000, 2000), oncrop: vi.fn() },
    });
    const canvas = screen.getByRole('application').querySelector('canvas')!;
    Object.defineProperty(canvas, 'clientWidth', { configurable: true, get: () => cssWidth });
    resize([], {} as ResizeObserver);
    await waitFor(() => expect(canvas.width).toBe(900));

    cssWidth = 500;
    resize([], {} as ResizeObserver);
    await waitFor(() => expect(canvas.width).toBe(1200));
  });
});
