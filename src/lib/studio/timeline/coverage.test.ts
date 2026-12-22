import { describe, expect, it } from 'vitest';
import type { components } from '$lib/api/types';
import { timelineCoverage } from './coverage';

type PlanSection = components['schemas']['PlanSection'];
type LyricsSection = components['schemas']['LyricsSection'];
type TimelineDocument = components['schemas']['TimelineDocument'];

describe('timelineCoverage', () => {
  it('counts sections, lyric lines and inferred words', () => {
    const sections = [
      { id: 'a', kind: 'verse', delivery: [], instrumental: false },
      { id: 'b', kind: 'instrumental', delivery: [], instrumental: true },
    ] as PlanSection[];
    const lyrics = [
      { section_id: 'a', lines: [{ text: 'one' }, { text: 'two' }] },
    ] as LyricsSection[];
    const document = {
      sections: [
        { section_id: 'a', start_ms: 0, end_ms: 1000 },
        { section_id: 'b', start_ms: 1100, end_ms: 2000 },
      ],
      lines: [
        {
          section_id: 'a',
          line_index: 0,
          start_ms: 100,
          end_ms: 500,
          words: [{ text: 'one', start_ms: 100, end_ms: 400, inferred: true }],
        },
      ],
    } as TimelineDocument;
    expect(timelineCoverage(sections, lyrics, document)).toEqual({
      sectionsTimed: 2,
      sectionsTotal: 2,
      linesTimed: 1,
      linesTotal: 2,
      inferredWords: 1,
      completeByCounts: false,
    });
  });

  it('requires an instrumental section span but no lyric lines', () => {
    const sections = [
      { id: 'a', kind: 'instrumental', delivery: [], instrumental: true },
    ] as PlanSection[];
    expect(
      timelineCoverage(sections, null, {
        sections: [{ section_id: 'a', start_ms: 0, end_ms: 500 }],
      } as TimelineDocument).completeByCounts,
    ).toBe(true);
  });
});
