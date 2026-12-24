import type { components } from '$lib/api/types';

export type PlanSection = components['schemas']['PlanSection'];
export type LyricsSection = components['schemas']['LyricsSection'];
type LyricLine = components['schemas']['LyricLine'];

interface OrderedLyricLine {
  sectionId: string;
  lineIndex: number;
  text: string;
}

export interface OrderedLyricsSection {
  section: PlanSection;
  lines: OrderedLyricLine[];
}

export function lineKey(sectionId: string, lineIndex: number): string {
  return `${sectionId}:${lineIndex}`;
}

/** Order lyric lines by plan position, then by their position inside the lyrics section. */
export function orderLyrics(
  planSections: readonly PlanSection[],
  lyricsSections: readonly LyricsSection[],
): OrderedLyricsSection[] {
  const lyricsBySection = new Map<string, LyricLine[]>();
  for (const lyricsSection of lyricsSections) {
    lyricsBySection.set(lyricsSection.section_id, lyricsSection.lines as LyricLine[]);
  }
  return planSections.map((section) => ({
    section,
    lines: (lyricsBySection.get(section.id) ?? []).map((line, lineIndex) => ({
      sectionId: section.id,
      lineIndex,
      text: line.text,
    })),
  }));
}
