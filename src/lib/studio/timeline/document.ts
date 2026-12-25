import type { components } from '$lib/api/types';
import { lineKey, type LyricsSection, type PlanSection } from './order';

type WireDocument = components['schemas']['TimelineDocument'];
type WireLine = components['schemas']['LineSpan'];
type WireWord = components['schemas']['WordSpan'];

export type SectionSpan = components['schemas']['SectionSpan'];
export type LineSpan = Omit<WireLine, 'words'> & { words: readonly WireWord[] };

/** A timeline being edited: every default filled in, never mutated. Each edit returns a new document
 *  and keeps the arrays it did not touch, so a reference comparison answers "did this change?". */
export interface TimelineDoc {
  readonly sections: readonly SectionSpan[];
  readonly lines: readonly LineSpan[];
}

/** What a timeline is checked against: the audio's duration and its linked plan and lyrics. */
export interface TimelineContext {
  readonly durationMs: number;
  readonly sections: readonly PlanSection[];
  /** Section id → its position in the plan. */
  readonly rank: ReadonlyMap<string, number>;
  /** Section id → its number of lyric lines. Empty when the audio links no lyrics. */
  readonly lineCounts: ReadonlyMap<string, number>;
}

export function timelineContext(
  durationMs: number,
  sections: readonly PlanSection[],
  lyrics: readonly LyricsSection[] | null,
): TimelineContext {
  return {
    durationMs,
    sections,
    rank: new Map(sections.map((section, index) => [section.id, index])),
    lineCounts: new Map((lyrics ?? []).map((item) => [item.section_id, item.lines.length])),
  };
}

/** Responses omit fields that hold their default (contract §16). */
export function docFromWire(content: WireDocument): TimelineDoc {
  return {
    sections: (content.sections ?? []) as SectionSpan[],
    lines: ((content.lines ?? []) as WireLine[]).map((line) => ({
      ...line,
      words: ((line.words ?? []) as WireWord[]).map((word) => ({
        ...word,
        inferred: word.inferred ?? false,
      })),
    })),
  };
}

export function docToWire(doc: TimelineDoc): WireDocument {
  return {
    sections: doc.sections.map((span) => ({ ...span })),
    lines: doc.lines.map((line) => ({ ...line, words: line.words.map((word) => ({ ...word })) })),
  };
}

const sameSpan = (a: { start_ms: number; end_ms: number }, b: typeof a) =>
  a.start_ms === b.start_ms && a.end_ms === b.end_ms;

function sameList<T>(a: readonly T[], b: readonly T[], same: (x: T, y: T) => boolean): boolean {
  return a === b || (a.length === b.length && a.every((item, index) => same(item, b[index]!)));
}

/** Content equality, cheap while a drag leaves `lines` untouched. */
export function sameDoc(a: TimelineDoc, b: TimelineDoc): boolean {
  return (
    sameList(a.sections, b.sections, (x, y) => x.section_id === y.section_id && sameSpan(x, y)) &&
    sameList(
      a.lines,
      b.lines,
      (x, y) =>
        x === y ||
        (lineKey(x.section_id, x.line_index) === lineKey(y.section_id, y.line_index) &&
          sameSpan(x, y) &&
          sameList(
            x.words,
            y.words,
            (v, w) => v.text === w.text && v.inferred === w.inferred && sameSpan(v, w),
          )),
    )
  );
}
