import type { SectionSpan, TimelineContext, TimelineDoc } from './document';

/** A gap shorter than this per section is left to its neighbour, not turned into slivers. */
const MIN_PLACED_SECTION_MS = 1000;
/** Rounding never leaves a seeded section narrower than this, room permitting. */
const MIN_SEEDED_SECTION_MS = 100;

/** The plan's sections end to end over the whole audio, scaled from their planned durations. */
export function seedFromPlan(ctx: TimelineContext): TimelineDoc {
  return { sections: layOut(ctx, 0, ctx.sections.length, 0, ctx.durationMs), lines: [] };
}

/** Give every gap to a section: to the untimed ones the plan puts there, else to the section before
 *  it (or, at the start of the audio, the one after). Lines are never touched. Returns the same
 *  document when nothing changes. */
export function fillGaps(doc: TimelineDoc, ctx: TimelineContext): TimelineDoc {
  const spans = new Map(doc.sections.map((span) => [span.section_id, span]));
  const filled: SectionSpan[] = [];
  let changed = false;
  let next = 0;
  while (next <= ctx.sections.length) {
    // [next, until) are untimed; `right` is the timed section that ends the gap, if any.
    let until = next;
    while (until < ctx.sections.length && !spans.has(ctx.sections[until]!.id)) until += 1;
    let right = until < ctx.sections.length ? spans.get(ctx.sections[until]!.id) : undefined;
    const left = filled.at(-1);
    const from = left?.end_ms ?? 0;
    const to = right?.start_ms ?? ctx.durationMs;
    const untimed = until - next;
    if (to > from) {
      if (untimed > 0 && to - from >= untimed * MIN_PLACED_SECTION_MS) {
        filled.push(...layOut(ctx, next, until, from, to));
        changed = true;
      } else if (left) {
        filled[filled.length - 1] = { ...left, end_ms: to };
        changed = true;
      } else if (right) {
        right = { ...right, start_ms: from };
        changed = true;
      }
    }
    if (right) filled.push(right);
    next = until + 1;
  }
  return changed ? { ...doc, sections: filled } : doc;
}

/** Sections [first, last) of the plan, back to back over [from, to), in planned proportion. A section
 *  with no planned duration counts as the plan's average. */
function layOut(
  ctx: TimelineContext,
  first: number,
  last: number,
  from: number,
  to: number,
): SectionSpan[] {
  const planned = ctx.sections.flatMap((section) => section.duration_seconds || []);
  const average = planned.length
    ? planned.reduce((sum, seconds) => sum + seconds, 0) / planned.length
    : 1;
  const sections = ctx.sections.slice(first, last);
  const weights = sections.map((section) => section.duration_seconds || average);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const least = Math.min(MIN_SEEDED_SECTION_MS, Math.floor((to - from) / sections.length));
  let start = from;
  let weightSoFar = 0;
  return sections.map((section, index) => {
    weightSoFar += weights[index]!;
    const share = from + Math.round(((to - from) * weightSoFar) / total);
    // Leave room for the sections still to come; the last one ends exactly at `to`.
    const latest = to - least * (sections.length - 1 - index);
    const end =
      index === sections.length - 1 ? to : Math.min(latest, Math.max(start + least, share));
    const span = { section_id: section.id, start_ms: start, end_ms: end };
    start = end;
    return span;
  });
}
