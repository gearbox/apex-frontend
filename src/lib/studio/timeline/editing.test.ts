import { describe, expect, it } from 'vitest';
import { boundaryLimits, moveBoundary, startSectionAt, untimeSectionLines } from './boundaries';
import { timelineContext, type LineSpan, type TimelineContext, type TimelineDoc } from './document';
import type { PlanSection } from './order';
import { fillGaps, seedFromPlan } from './seed';
import { nextTapTarget, tapLine } from './tapAlong';
import { validateTimeline } from './validate';

const section = (id: string, seconds: number | null = null): PlanSection => ({
  id,
  kind: 'verse',
  duration_seconds: seconds,
  delivery: [],
  instrumental: false,
});
const lyrics = (id: string, count: number) => ({
  section_id: id,
  lines: Array.from({ length: count }, (_, i) => ({ text: `${id}${i}`, delivery: [] })),
});
const span = (section_id: string, start_ms: number, end_ms: number) => ({
  section_id,
  start_ms,
  end_ms,
});
const line = (
  section_id: string,
  line_index: number,
  start_ms: number,
  end_ms: number,
): LineSpan => ({
  section_id,
  line_index,
  start_ms,
  end_ms,
  words: [],
});
const edges = (doc: TimelineDoc) => doc.sections.map((s) => [s.section_id, s.start_ms, s.end_ms]);
const starts = (doc: TimelineDoc) => doc.lines.map((l) => [l.line_index, l.start_ms, l.end_ms]);

describe('seeding', () => {
  it('lays the plan end to end, scaled to the audio', () => {
    const ctx = timelineContext(
      90_000,
      [section('a', 10), section('b', 30), section('c', 20)],
      null,
    );
    expect(edges(seedFromPlan(ctx))).toEqual([
      ['a', 0, 15_000],
      ['b', 15_000, 60_000],
      ['c', 60_000, 90_000],
    ]);
  });

  it('counts a section with no planned duration as an average one', () => {
    const ctx = timelineContext(60_000, [section('a', 10), section('b'), section('c', 30)], null);
    expect(edges(seedFromPlan(ctx)).map((e) => e[2])).toEqual([10_000, 30_000, 60_000]);
  });

  it('never makes an empty section', () => {
    const ctx = timelineContext(
      9_999,
      Array.from({ length: 64 }, (_, i) => section(`s${i}`, i === 0 ? 900 : 1)),
      null,
    );
    expect(validateTimeline(seedFromPlan(ctx), ctx)).toEqual([]);
  });
});

describe('filling gaps', () => {
  const plan = [section('intro', 10), section('v1', 20), section('solo', 10), section('v2', 20)];
  const ctx = timelineContext(60_000, plan, null);

  it('gives a gap to the untimed section the plan puts there', () => {
    const doc = { sections: [span('v1', 8_000, 25_000), span('v2', 40_000, 55_000)], lines: [] };
    expect(edges(fillGaps(doc, ctx))).toEqual([
      ['intro', 0, 8_000],
      ['v1', 8_000, 25_000],
      ['solo', 25_000, 40_000],
      ['v2', 40_000, 60_000],
    ]);
  });

  it('stretches a neighbour over a gap too short for the untimed section', () => {
    const doc = { sections: [span('v1', 900, 25_000), span('v2', 25_500, 60_000)], lines: [] };
    expect(edges(fillGaps(doc, ctx))).toEqual([
      ['v1', 0, 25_500],
      ['v2', 25_500, 60_000],
    ]);
  });

  it('returns the same document when nothing is left to fill', () => {
    const doc = seedFromPlan(ctx);
    expect(fillGaps(doc, ctx)).toBe(doc);
  });
});

describe('boundaries', () => {
  const ctx = timelineContext(
    60_000,
    [section('a'), section('b')],
    [lyrics('a', 2), lyrics('b', 1)],
  );
  const doc: TimelineDoc = {
    sections: [span('a', 0, 30_000), span('b', 30_000, 60_000)],
    lines: [line('a', 0, 5_000, 9_000), line('b', 0, 34_000, 40_000)],
  };
  const start = { sectionId: 'b', edge: 'start' } as const;

  it('moves a shared boundary for both sections and stops at timed lines on either side', () => {
    expect(edges(moveBoundary(doc, ctx, start, 32_000.4, true))).toEqual([
      ['a', 0, 32_000],
      ['b', 32_000, 60_000],
    ]);
    expect(moveBoundary(doc, ctx, start, 99_000, true).sections[1]!.start_ms).toBe(34_000);
    expect(moveBoundary(doc, ctx, start, 0, true).sections[1]!.start_ms).toBe(9_000);
    expect(boundaryLimits(doc, ctx, start, true)).toMatchObject({
      minStop: 'line',
      maxStop: 'line',
    });
  });

  it('opens a gap when the sections are not joined', () => {
    expect(edges(moveBoundary(doc, ctx, start, 33_000, false))).toEqual([
      ['a', 0, 30_000],
      ['b', 33_000, 60_000],
    ]);
    expect(moveBoundary(doc, ctx, start, 0, false)).toBe(doc);
  });

  it('is free again once the lines are untimed', () => {
    const freed = untimeSectionLines(untimeSectionLines(doc, 'a'), 'b');
    expect(moveBoundary(freed, ctx, start, 50_000, true).sections[1]!.start_ms).toBe(50_000);
    expect(untimeSectionLines(freed, 'a')).toBe(freed);
  });

  it('starts an untimed section at the playhead, after the lines before it', () => {
    const partial = { sections: [span('a', 0, 60_000)], lines: [line('a', 0, 5_000, 9_000)] };
    expect(edges(startSectionAt(partial, ctx, 'b', 30_000))).toEqual([
      ['a', 0, 30_000],
      ['b', 30_000, 60_000],
    ]);
    expect(startSectionAt(partial, ctx, 'b', 8_000)).toBe(partial);
  });
});

describe('tapping along', () => {
  const ctx = timelineContext(60_000, [section('a')], [lyrics('a', 4)]);
  const empty: TimelineDoc = { sections: [span('a', 10_000, 50_000)], lines: [] };

  function tapAll(doc: TimelineDoc, times: number[]) {
    for (const at of times) {
      const target = nextTapTarget(doc, ctx, 'a', at);
      if (!target) break;
      doc = tapLine(doc, ctx, 'a', target, at);
      expect(validateTimeline(doc, ctx)).toEqual([]);
    }
    return doc;
  }

  it('ends each line where the next begins, and the last at the end of its section', () => {
    expect(starts(tapAll(empty, [12_000, 20_000, 30_000, 41_000]))).toEqual([
      [0, 12_000, 20_000],
      [1, 20_000, 30_000],
      [2, 30_000, 41_000],
      [3, 41_000, 50_000],
    ]);
  });

  it('starts a line tapped during the lead-in at the start of the section', () => {
    expect(starts(tapAll(empty, [9_000]))).toEqual([[0, 10_000, 50_000]]);
  });

  it('keeps lines that were timed before, and times only the ones around them', () => {
    const doc = { ...empty, lines: [line('a', 1, 20_000, 25_000)] };
    expect(starts(tapAll(doc, [12_000, 27_000, 33_000]))).toEqual([
      [0, 12_000, 20_000],
      [1, 20_000, 25_000],
      [2, 27_000, 33_000],
      [3, 33_000, 50_000],
    ]);
  });

  it('continues after a break: the last tapped line gives way, a line with word times does not', () => {
    const broken = tapAll(empty, [12_000, 20_000]);
    expect(starts(broken)[1]).toEqual([1, 20_000, 50_000]);
    expect(starts(tapAll(broken, [30_000]))).toEqual([
      [0, 12_000, 20_000],
      [1, 20_000, 30_000],
      [2, 30_000, 50_000],
    ]);

    const words = [{ text: 'word', start_ms: 20_000, end_ms: 50_000, inferred: false }];
    const aligned = { ...empty, lines: [{ ...line('a', 1, 20_000, 50_000), words }] };
    expect(nextTapTarget(aligned, ctx, 'a', 30_000)).toBeNull();
  });

  it('passes over a line whose room is over', () => {
    const doc = { ...empty, lines: [line('a', 1, 20_000, 25_000)] };
    expect(nextTapTarget(doc, ctx, 'a', 22_000)?.lineIndex).toBe(2);
    expect(nextTapTarget(doc, ctx, 'a', 50_000)).toBeNull();
  });
});

/** A small deterministic generator, so a failure repeats. */
function random(seed: number) {
  let state = seed;
  const next = () => (state = (state * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
  return { int: (max: number) => Math.floor(next() * max), next };
}

it('no sequence of edits makes a timeline the server refuses', () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const { int, next } = random(seed);
    const plan = Array.from({ length: 1 + int(8) }, (_, i) =>
      section(`s${i}`, int(3) ? 1 + int(60) : null),
    );
    const words = plan.filter(() => int(4)).map((item) => lyrics(item.id, 1 + int(6)));
    const ctx: TimelineContext = timelineContext(5_000 + int(300_000), plan, words);
    let doc: TimelineDoc = int(2) ? seedFromPlan(ctx) : { sections: [], lines: [] };
    for (let step = 0; step < 60; step += 1) {
      const id = plan[int(plan.length)]!.id;
      const at = next() * ctx.durationMs * 1.1 - 100;
      switch (int(6)) {
        case 0:
          doc = fillGaps(doc, ctx);
          break;
        case 1:
          doc = startSectionAt(doc, ctx, id, at);
          break;
        case 2:
          if (!int(4)) doc = untimeSectionLines(doc, id);
          break;
        case 3: {
          const target = nextTapTarget(doc, ctx, id, at);
          if (!target) break;
          const aligned = doc.lines.filter((item) => item.words.length > 0);
          doc = tapLine(doc, ctx, id, target, at);
          expect(doc.lines.filter((item) => item.words.length > 0)).toEqual(aligned);
          // Some lines get word times, as Suno's have: no later tap may touch them.
          if (!int(4))
            doc = {
              ...doc,
              lines: doc.lines.map((item) =>
                item.section_id === id && item.line_index === target.lineIndex
                  ? { ...item, words: [{ ...item, text: 'word', inferred: false }] }
                  : item,
              ),
            };
          break;
        }
        default:
          doc = moveBoundary(
            doc,
            ctx,
            { sectionId: id, edge: int(2) ? 'start' : 'end' },
            at,
            int(2) === 0,
          );
      }
      expect(validateTimeline(doc, ctx), `seed ${seed}, step ${step}`).toEqual([]);
    }
  }
});
