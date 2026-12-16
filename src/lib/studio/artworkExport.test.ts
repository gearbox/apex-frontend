import { describe, expect, it, vi } from 'vitest';
import { soundcloudJpeg, ArtworkExportError } from './artworkExport';
import type { ArtworkBitmap } from './artworkEncode';

function bitmap(width = 4000): ArtworkBitmap {
  return { width, height: width, close: vi.fn() } as unknown as ArtworkBitmap;
}

describe('SoundCloud JPEG export', () => {
  it('returns a small JPEG unchanged', async () => {
    const jpeg = new Blob(['jpeg'], { type: 'image/jpeg' });
    const decode = vi.fn();
    await expect(
      soundcloudJpeg(jpeg, { content_type: 'image/jpeg', width: 1000, height: 1000 }, { decode }),
    ).resolves.toBe(jpeg);
    expect(decode).not.toHaveBeenCalled();
  });

  it('re-encodes a JPEG Blob when the server content type is PNG', async () => {
    const original = new Blob(['jpeg'], { type: 'image/jpeg' });
    const image = bitmap(1000);
    const decode = vi.fn().mockResolvedValue(image);
    const encode = vi.fn().mockResolvedValue(new Blob(['jpeg'], { type: 'image/jpeg' }));

    const result = await soundcloudJpeg(
      original,
      { content_type: 'image/png', width: 1000, height: 1000 },
      { decode, encode },
    );

    expect(result).not.toBe(original);
    expect(decode).toHaveBeenCalledWith(original);
    expect(encode).toHaveBeenCalledOnce();
    expect(image.close).toHaveBeenCalledOnce();
  });

  it('tries the quality ladder before shrinking the edge and never below 800', async () => {
    const calls: Array<[number, number]> = [];
    const image = bitmap(2000);
    const deps = {
      decode: vi.fn().mockResolvedValue(image),
      encode: vi.fn(async (_image: ArtworkBitmap, edge: number, quality: number) => {
        calls.push([edge, quality]);
        const size = edge === 1600 && quality === 0.9 ? 1_900_000 : 2_100_001;
        return new Blob([new Uint8Array(size)], { type: 'image/jpeg' });
      }),
    };
    await expect(
      soundcloudJpeg(
        new Blob(['png'], { type: 'image/png' }),
        {
          content_type: 'image/png',
          width: 2000,
          height: 2000,
        },
        deps,
      ),
    ).resolves.toMatchObject({ type: 'image/jpeg', size: 1_900_000 });
    expect(calls.slice(0, 4)).toEqual([
      [2000, 0.9],
      [2000, 0.82],
      [2000, 0.74],
      [2000, 0.66],
    ]);
    expect(calls[4]).toEqual([1600, 0.9]);
    expect(image.close).toHaveBeenCalledOnce();
  });

  it('stops at the 800 pixel floor and reports files that remain over 2 MB', async () => {
    const image = bitmap(800);
    await expect(
      soundcloudJpeg(
        new Blob(['png'], { type: 'image/png' }),
        {
          content_type: 'image/png',
          width: 800,
          height: 800,
        },
        {
          decode: async () => image,
          encode: async () => new Blob([new Uint8Array(2_000_001)], { type: 'image/jpeg' }),
        },
      ),
    ).rejects.toBeInstanceOf(ArtworkExportError);
    expect(image.close).toHaveBeenCalledOnce();
  });
});
