import { describe, expect, it } from 'vitest';
import { mixOf, toggleRequest, TRACK_IDS, UNTOUCHED } from './arrangement';
import { blockPoint, flightPath, lanePath, laneY, type Lanes } from './lanes';

const lanes: Lanes = { width: 700, height: 390, left: 140, step: 100, top: 90, gap: 66, fan: 44 };
const still = { time: 0, tape: false };
const { levels } = mixOf(UNTOUCHED);

/** How far the lane swings inside one part. */
const swing = (path: string, column: number) => {
  const points = [...path.matchAll(/L(-?[\d.]+) (-?[\d.]+)/g)].map(
    (m) => [+m[1]!, +m[2]!] as const,
  );
  const from = lanes.left + lanes.step * column;
  const inside = points.filter(([x]) => x > from && x < from + lanes.step).map(([, y]) => y);
  return Math.max(...inside) - Math.min(...inside);
};

describe('lanes', () => {
  it.each(TRACK_IDS)('%s starts and ends where the page’s line enters and leaves', (track) => {
    const path = lanePath(track, lanes, levels[track], still);
    expect(path).toMatch(/^M0 195C/);
    expect(path).toMatch(/ 700 195$/);
    expect(path).not.toMatch(/NaN|Infinity|undefined/);
  });

  it('are flat where a track is silent', () => {
    expect(swing(lanePath('drums', lanes, levels.drums, still), 0)).toBe(0);
    expect(swing(lanePath('drums', lanes, levels.drums, still), 2)).toBeGreaterThan(5);
  });

  it('swing wider when a track gets louder, and stay inside their row', () => {
    const louder = mixOf(toggleRequest(UNTOUCHED, 'moreBass')).levels;
    const normal = swing(lanePath('bass', lanes, levels.bass, still), 2);
    const loud = swing(lanePath('bass', lanes, louder.bass, still), 2);
    expect(loud).toBeGreaterThan(normal * 1.5);
    expect(loud).toBeLessThan(lanes.gap);
  });
});

describe('a request’s line', () => {
  const to = blockPoint(lanes, 'bass', 'chorus');
  const end = `${to.x} ${to.y}`;

  it('ends in the middle of its block', () => {
    expect(to).toEqual({ x: 390, y: laneY(lanes, 'bass') });
  });

  it('leaves sideways on a desktop and downwards on a phone', () => {
    const beside = flightPath({ left: 0, right: 290, top: 40, bottom: 86 }, { ...to, x: 700 }, 374);
    expect(beside).toMatch(/^M290 63C/);
    const below = flightPath({ left: 20, right: 180, top: -200, bottom: -160 }, to, 20);
    expect(below).toMatch(/^M100 -160C/);
    expect(below.endsWith(end)).toBe(true);
  });
});
