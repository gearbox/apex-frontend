import { describe, expect, it } from 'vitest';
import { SECTION_IDS } from '../sections';
import { wave } from './art';
import { ROUTES, routePath } from './route';

const sizes = [
  { name: 'phone', width: 390, height: 900, gutter: 30, slotWidth: 330 },
  { name: 'desktop', width: 1280, height: 700, gutter: 64, slotWidth: 540 },
];

describe.each(sizes)('routePath on a $name', ({ width, height, gutter, slotWidth }) => {
  const path = (id: (typeof SECTION_IDS)[number]) =>
    routePath(id, {
      width,
      height,
      gutter,
      slot: {
        x: ROUTES[id].enter === 'right' ? width - gutter - slotWidth : gutter,
        y: 200,
        width: slotWidth,
        height: 300,
      },
      wireY: 420,
    });
  const numbers = (d: string) => [...d.matchAll(/-?[\d.]+/g)].map(Number);

  it.each(SECTION_IDS.slice(1).map((id, i) => [SECTION_IDS[i]!, id] as const))(
    'joins %s to %s without a gap',
    (before, after) => {
      expect(numbers(path(before)).slice(-2)).toEqual([numbers(path(after))[0], height]);
      expect(numbers(path(after))[1]).toBe(0);
    },
  );

  it.each(SECTION_IDS)('draws %s with finite numbers, as one path', (id) => {
    expect(path(id)).not.toMatch(/NaN|Infinity|undefined/);
    expect(path(id).match(/M/g)).toHaveLength(1);
  });
});

it.each(['why', 'mix'] as const)('says that %s was not measured', (id) => {
  expect(() => routePath(id, { width: 390, height: 900, gutter: 30 })).toThrow(`"${id}"`);
});

it('moves the waveform with the sound', () => {
  const spread = (bins: Uint8Array) => Math.max(...wave(1280, bins).map(([, y]) => y));
  expect(spread(new Uint8Array(64).fill(255))).toBeGreaterThan(spread(new Uint8Array(64)));
});
