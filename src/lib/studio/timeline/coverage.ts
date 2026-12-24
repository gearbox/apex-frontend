import type { components } from '$lib/api/types';
import type { PlanSection } from './order';

type LyricsSection = components['schemas']['LyricsSection'];
type TimelineDocument = components['schemas']['TimelineDocument'];
type SectionSpan = components['schemas']['SectionSpan'];
type LineSpan = components['schemas']['LineSpan'];
type WordSpan = components['schemas']['WordSpan'];

export interface TimelineCoverage {
  sectionsTimed: number;
  sectionsTotal: number;
  linesTimed: number;
  linesTotal: number;
  inferredWords: number;
  completeByCounts: boolean;
}

/** Count visible coverage against the frozen plan and lyrics linked to an audio version. */
export function timelineCoverage(
  planSections: readonly PlanSection[],
  lyricsSections: readonly LyricsSection[] | null,
  document: TimelineDocument,
): TimelineCoverage {
  const sectionSpans = (document.sections ?? []) as SectionSpan[];
  const lineSpans = (document.lines ?? []) as LineSpan[];
  const lyricLineKeys = new Set<string>();
  for (const section of lyricsSections ?? []) {
    const lines = section.lines as components['schemas']['LyricLine'][];
    lines.forEach((_line, index) => lyricLineKeys.add(`${section.section_id}:${index}`));
  }

  const sectionIds = new Set(sectionSpans.map((span) => span.section_id));
  const timedLines = new Set(lineSpans.map((span) => `${span.section_id}:${span.line_index}`));
  const inferredWords = lineSpans.reduce((total, line) => {
    const words = (line.words ?? []) as WordSpan[];
    return total + words.filter((word) => word.inferred === true).length;
  }, 0);
  const sectionsTimed = planSections.filter((section) => sectionIds.has(section.id)).length;
  const linesTimed = [...lyricLineKeys].filter((key) => timedLines.has(key)).length;
  const sectionsTotal = planSections.length;
  const linesTotal = lyricLineKeys.size;

  return {
    sectionsTimed,
    sectionsTotal,
    linesTimed,
    linesTotal,
    inferredWords,
    completeByCounts: sectionsTimed === sectionsTotal && linesTimed === linesTotal,
  };
}
