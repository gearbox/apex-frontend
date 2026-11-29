import { describe, expect, it } from 'vitest';
import { MAX_UPLOAD_BYTES_BY_KIND } from './constants';

describe('per-kind upload limits', () => {
  it('keeps image and video at 20 MiB and allows audio up to 80 MiB', () => {
    expect(MAX_UPLOAD_BYTES_BY_KIND.image).toBe(20 * 1024 * 1024);
    expect(MAX_UPLOAD_BYTES_BY_KIND.video).toBe(20 * 1024 * 1024);
    expect(MAX_UPLOAD_BYTES_BY_KIND.audio).toBe(80 * 1024 * 1024);
  });
});
