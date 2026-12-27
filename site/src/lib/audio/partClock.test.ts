import { describe, expect, it } from 'vitest';
import { PART_IDS, type PartId } from '../mix/arrangement';
import { PartClock } from './partClock';

const STEP = 0.18;
/** Play `count` steps from song step `from` and collect [step, part] for every part that begins. */
const play = (clock: PartClock, from: number, count: number) =>
  Array.from({ length: count }, (_, i) => [i, clock.tick((from + i) * STEP, from + i)] as const)
    .filter((entry): entry is readonly [number, PartId] => entry[1] !== undefined)
    .map(([i, part]) => [from + i, part]);

describe('PartClock', () => {
  it('plays the parts in order, two bars each, and starts again', () => {
    expect(play(new PartClock(STEP, 0, 'intro'), 0, 161)).toEqual([
      ...PART_IDS.map((part, i) => [i * 32, part]),
      [160, 'intro'],
    ]);
  });

  it('keeps the song’s bar lines when it starts in the middle of a bar', () => {
    expect(play(new PartClock(STEP, 5, 'chorus'), 5, 58)).toEqual([[32, 'bridge']]);
  });

  it('jumps on the next beat', () => {
    const clock = new PartClock(STEP, 0, 'intro');
    play(clock, 0, 6);
    clock.jump('bridge');
    expect(play(clock, 6, 27)).toEqual([
      [8, 'bridge'],
      [32, 'last'],
    ]);
  });

  it('reports what is heard now, not what is already scheduled', () => {
    const clock = new PartClock(STEP, 0, 'intro');
    play(clock, 0, 20);
    expect(clock.position(8 * STEP)).toBeCloseTo(8 / 32);
    expect(clock.position(8.5 * STEP)).toBeCloseTo(8.5 / 32);
  });

  it('never leaves the song, even after a stall', () => {
    const clock = new PartClock(STEP, 0, 'last');
    play(clock, 0, 32);
    expect(clock.position(1e6)).toBeLessThan(PART_IDS.length);
  });
});
