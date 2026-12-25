import { describe, expect, it } from 'vitest';
import { formatTimelineMs, formatTimelineMsExact, parseTimelineMs } from './time';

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

describe('editing time format', () => {
  it.each([0, 1, 999, 62_345, 3_661_234])('round trips %i milliseconds', (milliseconds) => {
    expect(parseTimelineMs(formatTimelineMsExact(milliseconds))).toBe(milliseconds);
  });

  it('accepts comma decimals and seconds without a minute field', () => {
    expect(parseTimelineMs('1:02.345')).toBe(62_345);
    expect(parseTimelineMs('62,345')).toBe(62_345);
    expect(parseTimelineMs('1:02')).toBe(62_000);
    expect(parseTimelineMs('nope')).toBeNull();
  });
});
