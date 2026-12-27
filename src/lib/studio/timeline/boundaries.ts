import type { SectionSpan, TimelineContext, TimelineDoc } from './document';

type BoundaryEdge = 'start' | 'end';
export interface BoundaryRef {
  sectionId: string;
  edge: BoundaryEdge;
}
/** Where a boundary may go, and what stops it on each side. */
export interface BoundaryLimits {
  minMs: number;
  maxMs: number;
  minStop: BoundaryStop;
  maxStop: BoundaryStop;
}
type BoundaryStop = 'audio' | 'section' | 'line' | 'length';

const MIN_SECTION_MS = 100;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** The timed sections around a plan section. */
function neighbours(doc: TimelineDoc, ctx: TimelineContext, sectionId: string) {
  const rank = ctx.rank.get(sectionId) ?? -1;
  let previous: SectionSpan | undefined;
  let next: SectionSpan | undefined;
  for (const span of doc.sections) {
    const other = ctx.rank.get(span.section_id) ?? -1;
    if (other < rank) previous = span;
    else if (other > rank && !next) next = span;
  }
  return { previous, next };
}

/** The stretch a section's timed lines cover, which none of its boundaries may enter. */
function timedLines(doc: TimelineDoc, sectionId: string): { from: number; to: number } | null {
  const lines = doc.lines.filter((line) => line.section_id === sectionId);
  if (lines.length === 0) return null;
  return {
    from: Math.min(...lines.map((line) => line.start_ms)),
    to: Math.max(...lines.map((line) => line.end_ms)),
  };
}

type Stop = { ms: number; stop: BoundaryStop };

/** How late a section may start, and how early it may end. */
function latestStart(doc: TimelineDoc, span: SectionSpan): Stop {
  const lines = timedLines(doc, span.section_id);
  const byLength = span.end_ms - MIN_SECTION_MS;
  return lines && lines.from <= byLength
    ? { ms: lines.from, stop: 'line' }
    : { ms: byLength, stop: 'length' };
}
function earliestEnd(doc: TimelineDoc, span: SectionSpan): Stop {
  const lines = timedLines(doc, span.section_id);
  const byLength = span.start_ms + MIN_SECTION_MS;
  return lines && lines.to >= byLength
    ? { ms: lines.to, stop: 'line' }
    : { ms: byLength, stop: 'length' };
}

function joinedNeighbour(
  doc: TimelineDoc,
  ctx: TimelineContext,
  span: SectionSpan,
  edge: BoundaryEdge,
  joined: boolean,
): SectionSpan | undefined {
  if (!joined) return undefined;
  const { previous, next } = neighbours(doc, ctx, span.section_id);
  if (edge === 'start') return previous?.end_ms === span.start_ms ? previous : undefined;
  return next?.start_ms === span.end_ms ? next : undefined;
}

/** `null` when the section is not timed. With `joined`, a boundary two sections share moves for both. */
export function boundaryLimits(
  doc: TimelineDoc,
  ctx: TimelineContext,
  { sectionId, edge }: BoundaryRef,
  joined: boolean,
): BoundaryLimits | null {
  const span = doc.sections.find((item) => item.section_id === sectionId);
  if (!span) return null;
  const { previous, next } = neighbours(doc, ctx, sectionId);
  const partner = joinedNeighbour(doc, ctx, span, edge, joined);
  let min: Stop;
  let max: Stop;
  if (edge === 'start') {
    max = latestStart(doc, span);
    if (partner) min = earliestEnd(doc, partner);
    else min = previous ? { ms: previous.end_ms, stop: 'section' } : { ms: 0, stop: 'audio' };
  } else {
    min = earliestEnd(doc, span);
    if (partner) max = latestStart(doc, partner);
    else
      max = next ? { ms: next.start_ms, stop: 'section' } : { ms: ctx.durationMs, stop: 'audio' };
  }
  // A section Suno made shorter than the minimum may keep its boundary where it is.
  const current = edge === 'start' ? span.start_ms : span.end_ms;
  return {
    minMs: Math.min(min.ms, current),
    maxMs: Math.max(max.ms, current),
    minStop: min.stop,
    maxStop: max.stop,
  };
}

/** Move one boundary as near to `targetMs` as its limits allow. The one way a boundary moves: drag,
 *  playhead, nudge and typed times all come here, and so will beat snapping. */
export function moveBoundary(
  doc: TimelineDoc,
  ctx: TimelineContext,
  ref: BoundaryRef,
  targetMs: number,
  joined: boolean,
): TimelineDoc {
  const limits = boundaryLimits(doc, ctx, ref, joined);
  const span = doc.sections.find((item) => item.section_id === ref.sectionId);
  if (!limits || !span) return doc;
  const at = clamp(Math.round(targetMs), limits.minMs, limits.maxMs);
  if (at === (ref.edge === 'start' ? span.start_ms : span.end_ms)) return doc;
  const partner = joinedNeighbour(doc, ctx, span, ref.edge, joined);
  return {
    ...doc,
    sections: doc.sections.map((item) => {
      if (item === span)
        return ref.edge === 'start' ? { ...item, start_ms: at } : { ...item, end_ms: at };
      if (item === partner)
        return ref.edge === 'start' ? { ...item, end_ms: at } : { ...item, start_ms: at };
      return item;
    }),
  };
}

/** Where an untimed section may start: after the lines of the section before it, and before the next
 *  timed section. `null` when it is timed already, or there is no room. */
export function sectionStartWindow(
  doc: TimelineDoc,
  ctx: TimelineContext,
  sectionId: string,
): { minMs: number; maxMs: number } | null {
  if (!ctx.rank.has(sectionId) || doc.sections.some((span) => span.section_id === sectionId))
    return null;
  const { previous, next } = neighbours(doc, ctx, sectionId);
  const minMs = previous ? Math.min(earliestEnd(doc, previous).ms, previous.end_ms) : 0;
  const maxMs = (next?.start_ms ?? ctx.durationMs) - MIN_SECTION_MS;
  return minMs <= maxMs ? { minMs, maxMs } : null;
}

/** Time an untimed section from `atMs` to the next timed section, cutting the one before it short. */
export function startSectionAt(
  doc: TimelineDoc,
  ctx: TimelineContext,
  sectionId: string,
  atMs: number,
): TimelineDoc {
  const window = sectionStartWindow(doc, ctx, sectionId);
  const at = Math.round(atMs);
  if (!window || at < window.minMs || at > window.maxMs) return doc;
  const { previous, next } = neighbours(doc, ctx, sectionId);
  const added = { section_id: sectionId, start_ms: at, end_ms: next?.start_ms ?? ctx.durationMs };
  const sections = doc.sections.map((span) =>
    span === previous && span.end_ms > at ? { ...span, end_ms: at } : span,
  );
  sections.splice(previous ? doc.sections.indexOf(previous) + 1 : 0, 0, added);
  return { ...doc, sections };
}

export function untimeSectionLines(doc: TimelineDoc, sectionId: string): TimelineDoc {
  const lines = doc.lines.filter((line) => line.section_id !== sectionId);
  return lines.length === doc.lines.length ? doc : { ...doc, lines };
}
