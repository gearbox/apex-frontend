import { describe, expect, it } from 'vitest';
import type { components } from '$lib/api/types';
import { lineKey, orderLyrics } from './order';

type PlanSection = components['schemas']['PlanSection'];
type LyricsSection = components['schemas']['LyricsSection'];

function planSection(id: string): PlanSection {
  return { id, kind: 'verse', delivery: [], instrumental: false };
}

describe('orderLyrics', () => {
  it('uses plan section order even when lyrics list sections differently', () => {
    const groups = orderLyrics([planSection('a'), planSection('b')], [
      { section_id: 'b', lines: [{ text: 'second' }, { text: 'third' }] },
      { section_id: 'a', lines: [{ text: 'first' }] },
    ] as LyricsSection[]);
    expect(groups.flatMap((group) => group.lines.map((line) => line.text))).toEqual([
      'first',
      'second',
      'third',
    ]);
    expect(lineKey('b', 1)).toBe('b:1');
  });
});
