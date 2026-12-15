import { ARTWORK_MIN_EDGE } from './artwork';

export interface SquareCrop {
  x: number;
  y: number;
  size: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface SourceRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function validDimension(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

export function initialCrop(width: number, height: number): SquareCrop {
  const size = Math.min(validDimension(width), validDimension(height));
  return { x: (width - size) / 2, y: (height - size) / 2, size };
}

export function clampCrop(crop: SquareCrop, width: number, height: number): SquareCrop {
  const w = validDimension(width);
  const h = validDimension(height);
  const size = Math.min(Math.max(0, crop.size), w, h);
  return {
    x: Math.min(Math.max(0, crop.x), w - size),
    y: Math.min(Math.max(0, crop.y), h - size),
    size,
  };
}

/** Zoom around a source-image point and stop before the selected edge drops below 800 px. */
export function zoomCrop(
  crop: SquareCrop,
  factor: number,
  focus: Point,
  width: number,
  height: number,
): SquareCrop {
  const bounded = clampCrop(crop, width, height);
  if (!Number.isFinite(factor) || factor <= 0 || bounded.size === 0) return bounded;
  const maxZoomSize = Math.min(validDimension(width), validDimension(height));
  const minSize = Math.min(ARTWORK_MIN_EDGE, maxZoomSize);
  const size = Math.min(maxZoomSize, Math.max(minSize, bounded.size / factor));
  const anchorX = Math.min(Math.max(focus.x, bounded.x), bounded.x + bounded.size);
  const anchorY = Math.min(Math.max(focus.y, bounded.y), bounded.y + bounded.size);
  const ratioX = (anchorX - bounded.x) / bounded.size;
  const ratioY = (anchorY - bounded.y) / bounded.size;
  return clampCrop({ size, x: anchorX - ratioX * size, y: anchorY - ratioY * size }, width, height);
}

export function panCrop(
  crop: SquareCrop,
  dx: number,
  dy: number,
  width: number,
  height: number,
): SquareCrop {
  return clampCrop(
    {
      ...crop,
      x: crop.x + (Number.isFinite(dx) ? dx : 0),
      y: crop.y + (Number.isFinite(dy) ? dy : 0),
    },
    width,
    height,
  );
}

export function isFullSquare(crop: SquareCrop, width: number, height: number): boolean {
  if (width !== height) return false;
  const expected = initialCrop(width, height);
  return (
    Math.abs(crop.x - expected.x) < 0.5 &&
    Math.abs(crop.y - expected.y) < 0.5 &&
    Math.abs(crop.size - expected.size) < 0.5
  );
}

export function toSourceRect(crop: SquareCrop): SourceRect {
  const size = Math.max(0, Math.floor(crop.size));
  const x = Math.max(0, Math.floor(crop.x));
  const y = Math.max(0, Math.floor(crop.y));
  return { x, y, width: size, height: size };
}
