import { describe, expect, it } from 'vitest';
import { SECTION_IDS } from '../sections';
import { mixOf, PART_IDS, UNTOUCHED } from '../mix/arrangement';
import { partScene } from './partScene';
import { SCENES, STEMS } from './scenes';

const pairs = SECTION_IDS.slice(1).map((id, i) => [SECTION_IDS[i]!, id] as const);

describe('scenes', () => {
  // The first version changed levels only slightly, and nobody could hear it.
  it.each(pairs)('brings an instrument in or out between %s and %s', (before, after) => {
    const plays = (id: (typeof SECTION_IDS)[number]) => {
      // The toy sequencer opens on its chorus.
      const { levels } = id === 'mix' ? partScene(mixOf(UNTOUCHED), 'chorus') : SCENES[id];
      return STEMS.filter((stem) => (levels[stem] ?? 0) > 0);
    };
    const now = new Set(plays(after));
    const then = new Set(plays(before));
    const changed = STEMS.filter((stem) => now.has(stem) !== then.has(stem));
    // Bass doesn't count: phone speakers barely reproduce it.
    expect(changed.filter((stem) => stem !== 'bass').length).toBeGreaterThan(0);
  });

  it('every part of the untouched toy song has its own band', () => {
    const bands = PART_IDS.map((part) => JSON.stringify(partScene(mixOf(UNTOUCHED), part).levels));
    expect(new Set(bands).size).toBe(PART_IDS.length);
  });
});
