import type { LineSpan, TimelineContext, TimelineDoc } from './document';
import { lineRank } from './validate';

const MIN_LINE_MS = 100;

export interface TapTarget {
  lineIndex: number;
  /** The line may start in [minMs, maxMs] and runs to `endMs` until the next tap ends it. */
  minMs: number;
  maxMs: number;
  endMs: number;
}

/** The next line a tap at `atMs` would time: the first untimed line of the section whose room is not
 *  over yet. A line without word times was tapped (or typed) by the user and lasts until the next
 *  one starts, so the next tap may cut it short, now or in a later session. A line with word times is
 *  never touched. */
export function nextTapTarget(
  doc: TimelineDoc,
  ctx: TimelineContext,
  sectionId: string,
  atMs: number,
): TapTarget | null {
  const section = doc.sections.find((span) => span.section_id === sectionId);
  if (!section) return null;
  const timed = new Map(
    doc.lines.filter((line) => line.section_id === sectionId).map((l) => [l.line_index, l]),
  );
  const count = ctx.lineCounts.get(sectionId) ?? 0;
  let previous: LineSpan | undefined;
  for (let lineIndex = 0; lineIndex < count; lineIndex += 1) {
    const line = timed.get(lineIndex);
    if (line) {
      previous = line;
      continue;
    }
    let after = lineIndex + 1;
    while (after < count && !timed.has(after)) after += 1;
    const endMs = timed.get(after)?.start_ms ?? section.end_ms;
    const minMs = !previous
      ? section.start_ms
      : previous.words.length === 0
        ? previous.start_ms + MIN_LINE_MS
        : previous.end_ms;
    const maxMs = endMs - MIN_LINE_MS;
    if (minMs <= maxMs && Math.round(atMs) <= maxMs) return { lineIndex, minMs, maxMs, endMs };
  }
  return null;
}

/** Start the target line at the tap. The line tapped before it ends there. */
export function tapLine(
  doc: TimelineDoc,
  ctx: TimelineContext,
  sectionId: string,
  target: TapTarget,
  atMs: number,
): TimelineDoc {
  const start = Math.max(target.minMs, Math.min(target.maxMs, Math.round(atMs)));
  const added: LineSpan = {
    section_id: sectionId,
    line_index: target.lineIndex,
    start_ms: start,
    end_ms: target.endMs,
    words: [],
  };
  const rank = lineRank(added, ctx);
  const at = doc.lines.findIndex((line) => lineRank(line, ctx) > rank);
  const lines = doc.lines.map((line) =>
    line.section_id === sectionId && line.start_ms < start && line.end_ms > start
      ? { ...line, end_ms: start }
      : line,
  );
  lines.splice(at < 0 ? lines.length : at, 0, added);
  return { ...doc, lines };
}
