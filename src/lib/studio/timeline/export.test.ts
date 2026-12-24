import { describe, expect, it } from 'vitest';
import { timelineExportFilename } from './export';

describe('timelineExportFilename', () => {
  it('removes characters outside the filename allowlist and falls back when empty', () => {
    expect(timelineExportFilename('Miša / #4', 3, 12, 'lrc')).toBe('Miša  4 - v3 - t12.lrc');
    expect(timelineExportFilename('🎵', 1, 1, 'srt')).toBe('timeline - v1 - t1.srt');
  });
});
