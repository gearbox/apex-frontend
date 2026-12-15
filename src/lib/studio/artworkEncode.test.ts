import { describe, expect, it, vi } from 'vitest';
import {
  decodeImage,
  encodeArtwork,
  ArtworkEncodingError,
  type ArtworkBitmap,
  type ArtworkCanvas,
} from './artworkEncode';

function fakeBitmap(width = 4000, height = 3200): ArtworkBitmap {
  return { width, height, close: vi.fn() } as unknown as ArtworkBitmap;
}

describe('artwork encoding', () => {
  it('requests EXIF orientation and decodes only from the provided blob', async () => {
    const bitmap = fakeBitmap();
    const create = vi.fn().mockResolvedValue(bitmap);
    vi.stubGlobal('createImageBitmap', create);
    const result = await decodeImage(new Blob(['image'], { type: 'image/jpeg' }));
    expect(result).toBe(bitmap);
    expect(create).toHaveBeenCalledWith(expect.any(Blob), { imageOrientation: 'from-image' });
  });

  it('fills white before drawing, caps output at 3000 and encodes JPEG at 0.92', async () => {
    const bitmap = fakeBitmap();
    const calls: unknown[][] = [];
    const context = {
      fillStyle: '',
      fillRect: (...args: unknown[]) => calls.push(['fillRect', ...args]),
      drawImage: (...args: unknown[]) => calls.push(['drawImage', ...args]),
    };
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => context,
      toBlob: (callback: BlobCallback, type?: string, quality?: number) => {
        calls.push(['toBlob', type, quality]);
        callback(new Blob(['jpeg'], { type: 'image/jpeg' }));
      },
    } as ArtworkCanvas;
    const blob = await encodeArtwork(
      bitmap,
      { x: 100, y: 200, width: 3500, height: 3500 },
      { createCanvas: () => canvas },
    );
    expect([canvas.width, canvas.height]).toEqual([3000, 3000]);
    expect(blob.type).toBe('image/jpeg');
    expect(calls[0]).toEqual(['fillRect', 0, 0, 3000, 3000]);
    expect(calls[1][0]).toBe('drawImage');
    expect(calls[2]).toEqual(['toBlob', 'image/jpeg', 0.92]);
  });

  it('rejects a browser fallback to PNG as an encode failure', async () => {
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn() }),
      toBlob: (callback: BlobCallback) => callback(new Blob(['png'], { type: 'image/png' })),
    } as ArtworkCanvas;
    await expect(
      encodeArtwork(
        fakeBitmap(),
        { x: 0, y: 0, width: 1000, height: 1000 },
        {
          createCanvas: () => canvas,
        },
      ),
    ).rejects.toMatchObject({ reason: 'encode_failed' });
    expect(new ArtworkEncodingError('encode_failed')).toBeInstanceOf(Error);
  });
});
