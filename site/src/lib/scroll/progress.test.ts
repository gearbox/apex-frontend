import { describe, expect, it } from 'vitest';
import { activeIndex, barProgress, drawn, headTarget } from './progress';

const spans = [0, 700, 1300, 2200].map((top, i, all) => ({
  top,
  height: (all[i + 1] ?? 3000) - top,
}));
const at = (scrollTop: number) => ({ scrollTop, height: 800, pageHeight: 3000 });
const steps = Array.from({ length: 221 }, (_, i) => at(i * 10));

describe('scroll progress', () => {
  it('finishes every section by the end of the page', () => {
    const head = headTarget(at(2200));
    expect(spans.map((span) => drawn(head, span))).toEqual([1, 1, 1, 1]);
  });

  it('never moves the line or the tram backwards while scrolling down', () => {
    for (const measure of [headTarget, (v: ReturnType<typeof at>) => barProgress(v, spans)]) {
      const values = steps.map(measure);
      expect(values).toEqual([...values].sort((a, b) => a - b));
    }
  });

  it('starts at the first section and reaches the last', () => {
    expect(activeIndex(at(0), spans)).toBe(0);
    expect(activeIndex(at(-80), spans)).toBe(0); // iOS rubber-banding
    expect(activeIndex(at(950), spans)).toBe(2);
    expect(activeIndex(at(2200), spans)).toBe(3);
    expect([barProgress(at(-80), spans), barProgress(at(2200), spans)]).toEqual([0, 1]);
  });
});
