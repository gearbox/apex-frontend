import { describe, expect, it } from 'vitest';
import { downsamplePeaks } from './peaks';

describe('downsamplePeaks', () => {
  it('takes the largest absolute peak per output slice and normalizes it', () => {
    expect(downsamplePeaks([-64, 32, -128, 10, 0, 64, -32, 0], 2)).toEqual([1, 0.5]);
  });

  it('returns the requested number of zero bars for empty peaks', () => {
    expect(downsamplePeaks([], 4)).toEqual([0, 0, 0, 0]);
  });

  it('clamps the result and always returns the requested length', () => {
    const values = downsamplePeaks([-256, 0, 12, 0], 3);
    expect(values).toHaveLength(3);
    expect(values.every((value) => value >= 0 && value <= 1)).toBe(true);
  });
});
