import { describe, expect, it } from 'vitest';
import { formatTimelineMs } from './time';

describe('formatTimelineMs', () => {
  it('formats centiseconds with unpadded total minutes', () => {
    expect(formatTimelineMs(0)).toBe('0:00.00');
    expect(formatTimelineMs(61_239)).toBe('1:01.23');
    expect(formatTimelineMs(3_599_999)).toBe('59:59.99');
  });

  it('adds an hour field for long audio', () => {
    expect(formatTimelineMs(3_600_129)).toBe('1:00:00.12');
  });
});
