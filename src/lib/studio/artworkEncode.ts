import { ARTWORK_OUTPUT_MAX_EDGE } from './artwork';
import type { SourceRect } from './cropMath';

const MAX_DECODE_PIXELS = 50_000_000;

type ArtworkEncodingReason = 'decode_failed' | 'encode_failed' | 'canvas_too_large';

export class ArtworkEncodingError extends Error {
  constructor(
    readonly reason: ArtworkEncodingReason,
    options?: ErrorOptions,
  ) {
    super(reason, options);
    this.name = 'ArtworkEncodingError';
  }
}

export class ArtworkTooLargeError extends Error {
  constructor() {
    super('artwork_too_large');
    this.name = 'ArtworkTooLargeError';
  }
}

export type ArtworkBitmap = ImageBitmap;

export async function decodeImage(blob: Blob): Promise<ArtworkBitmap> {
  if (typeof createImageBitmap !== 'function') throw new ArtworkEncodingError('decode_failed');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch (error) {
    throw new ArtworkEncodingError('decode_failed', { cause: error });
  }
  if (bitmap.width * bitmap.height > MAX_DECODE_PIXELS) {
    bitmap.close();
    throw new ArtworkEncodingError('canvas_too_large');
  }
  return bitmap;
}

export interface ArtworkCanvasContext {
  fillStyle: string | CanvasGradient | CanvasPattern;
  fillRect(x: number, y: number, width: number, height: number): void;
  drawImage(
    image: CanvasImageSource,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void;
}

export interface ArtworkCanvas {
  width: number;
  height: number;
  getContext(contextId: '2d'): ArtworkCanvasContext | null;
  toBlob(callback: BlobCallback, type?: string, quality?: number): void;
}

interface ArtworkEncodeDeps {
  createCanvas: () => ArtworkCanvas;
}

const browserEncodeDeps: ArtworkEncodeDeps = {
  createCanvas: () => document.createElement('canvas'),
};

function canvasToJpeg(canvas: ArtworkCanvas, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.type !== 'image/jpeg') {
            reject(new ArtworkEncodingError('encode_failed'));
            return;
          }
          resolve(blob);
        },
        'image/jpeg',
        quality,
      );
    } catch (error) {
      reject(new ArtworkEncodingError('encode_failed', { cause: error }));
    }
  });
}

export async function encodeSquareJpeg(
  bitmap: ArtworkBitmap,
  rect: SourceRect,
  edge: number,
  quality: number,
  deps: ArtworkEncodeDeps = browserEncodeDeps,
): Promise<Blob> {
  if (!Number.isFinite(edge) || edge < 1) throw new ArtworkEncodingError('encode_failed');
  const canvas = deps.createCanvas();
  canvas.width = edge;
  canvas.height = edge;
  const context = canvas.getContext('2d');
  if (!context) throw new ArtworkEncodingError('encode_failed');
  try {
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, edge, edge);
    context.drawImage(bitmap, rect.x, rect.y, rect.width, rect.height, 0, 0, edge, edge);
    return await canvasToJpeg(canvas, quality);
  } catch (error) {
    if (error instanceof ArtworkEncodingError) throw error;
    throw new ArtworkEncodingError('encode_failed', { cause: error });
  }
}

export function encodeArtwork(
  bitmap: ArtworkBitmap,
  rect: SourceRect,
  deps: ArtworkEncodeDeps = browserEncodeDeps,
): Promise<Blob> {
  const edge = Math.min(rect.width, rect.height, ARTWORK_OUTPUT_MAX_EDGE);
  return encodeSquareJpeg(bitmap, rect, edge, 0.92, deps);
}

export function artworkFilename(blob: Blob, edge: number): File {
  const squareEdge = Math.max(1, Math.floor(edge));
  return new File([blob], `artwork-${squareEdge}x${squareEdge}.jpg`, { type: 'image/jpeg' });
}
