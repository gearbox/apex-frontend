import { ARTWORK_MIN_EDGE, ARTWORK_OUTPUT_MAX_EDGE, SOUNDCLOUD_MAX_BYTES } from './artwork';
import type { ArtworkBitmap, ArtworkCanvas, ArtworkCanvasContext } from './artworkEncode';

const QUALITY_LADDER = [0.9, 0.82, 0.74, 0.66] as const;
const SCALE_STEP = 0.8;

export class ArtworkExportError extends Error {
  constructor(readonly reason: 'too_large' | 'decode_failed' | 'encode_failed') {
    super(reason);
    this.name = 'ArtworkExportError';
  }
}

interface ArtworkExportMeta {
  content_type: string;
  width?: number | null;
  height?: number | null;
}

interface ArtworkExportDeps {
  decode: (blob: Blob) => Promise<ArtworkBitmap>;
  encode: (bitmap: ArtworkBitmap, edge: number, quality: number) => Promise<Blob>;
}

function defaultDecode(blob: Blob): Promise<ImageBitmap> {
  if (typeof createImageBitmap !== 'function')
    return Promise.reject(new ArtworkExportError('decode_failed'));
  return createImageBitmap(blob, { imageOrientation: 'from-image' }).catch(() => {
    throw new ArtworkExportError('decode_failed');
  });
}

function defaultEncode(bitmap: ArtworkBitmap, edge: number, quality: number): Promise<Blob> {
  const canvas = document.createElement('canvas') as unknown as ArtworkCanvas;
  canvas.width = edge;
  canvas.height = edge;
  const context = canvas.getContext('2d') as ArtworkCanvasContext | null;
  if (!context) return Promise.reject(new ArtworkExportError('encode_failed'));
  try {
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, edge, edge);
    context.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height, 0, 0, edge, edge);
  } catch {
    return Promise.reject(new ArtworkExportError('encode_failed'));
  }
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => {
          if (blob?.type === 'image/jpeg') resolve(blob);
          else reject(new ArtworkExportError('encode_failed'));
        },
        'image/jpeg',
        quality,
      );
    } catch {
      reject(new ArtworkExportError('encode_failed'));
    }
  });
}

function candidateEdges(maxEdge: number): number[] {
  const edges: number[] = [];
  let edge = Math.min(maxEdge, ARTWORK_OUTPUT_MAX_EDGE);
  while (edge >= ARTWORK_MIN_EDGE) {
    edges.push(Math.floor(edge));
    if (edge === ARTWORK_MIN_EDGE) break;
    edge = Math.max(ARTWORK_MIN_EDGE, Math.floor(edge * SCALE_STEP));
  }
  return edges;
}

export async function soundcloudJpeg(
  original: Blob,
  meta: ArtworkExportMeta,
  deps: Partial<ArtworkExportDeps> = {},
): Promise<Blob> {
  if (
    (meta.content_type === 'image/jpeg' || original.type === 'image/jpeg') &&
    original.size <= SOUNDCLOUD_MAX_BYTES
  )
    return original;

  const decode = deps.decode ?? defaultDecode;
  const encode = deps.encode ?? defaultEncode;
  let bitmap: ArtworkBitmap;
  try {
    bitmap = await decode(original);
  } catch (error) {
    if (error instanceof ArtworkExportError) throw error;
    throw new ArtworkExportError('decode_failed');
  }

  try {
    const knownEdge =
      meta.width != null && meta.height != null
        ? Math.min(meta.width, meta.height)
        : Math.min(bitmap.width, bitmap.height);
    const edges = candidateEdges(knownEdge);
    if (edges.length === 0) throw new ArtworkExportError('too_large');
    for (const edge of edges) {
      for (const quality of QUALITY_LADDER) {
        let result: Blob;
        try {
          result = await encode(bitmap, edge, quality);
        } catch (error) {
          if (error instanceof ArtworkExportError) throw error;
          throw new ArtworkExportError('encode_failed');
        }
        if (result.type !== 'image/jpeg') throw new ArtworkExportError('encode_failed');
        if (result.size <= SOUNDCLOUD_MAX_BYTES) return result;
      }
    }
    throw new ArtworkExportError('too_large');
  } finally {
    bitmap.close();
  }
}
