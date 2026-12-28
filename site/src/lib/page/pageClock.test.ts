import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Clock, easing, type Frame } from './pageClock';

let frames: Map<number, FrameRequestCallback>;
let resize: () => void;
let calm: EventTarget & { matches: boolean };
let stop: (() => void) | undefined;

/** Run the frame that is waiting, if any, at `now` ms. */
function step(now: number): boolean {
  const waiting = [...frames.values()];
  frames.clear();
  for (const callback of waiting) callback(now);
  return waiting.length > 0;
}

const scrollTo = (y: number) => {
  Object.defineProperty(window, 'scrollY', { configurable: true, value: y });
  window.dispatchEvent(new Event('scroll'));
};

const hideTab = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange'));
};

/** A clock over two sections of 1000 px each, and what it told its one subscriber. */
function started() {
  const clock = new Clock();
  const reads: number[] = [];
  for (const [index, id] of (['start', 'why'] as const).entries()) {
    const element = document.createElement('section');
    element.getBoundingClientRect = () => {
      reads.push(index);
      return { top: index * 1000 - window.scrollY, height: 1000 } as DOMRect;
    };
    clock.section(id, element);
  }
  const seen: Frame[] = [];
  const measure = vi.fn();
  clock.add({ measure, frame: (frame) => void seen.push(frame) });
  stop = clock.start();
  resize();
  return { clock, seen, measure, reads };
}

beforeEach(() => {
  let id = 0;
  frames = new Map();
  calm = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal('matchMedia', () => calm);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(++id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (handle: number) => void frames.delete(handle));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
  Object.defineProperty(document.documentElement, 'scrollHeight', {
    configurable: true,
    value: 2000,
  });
  scrollTo(0);
});

afterEach(() => {
  stop?.();
  hideTab(false);
  vi.unstubAllGlobals();
});

describe('easing', () => {
  it('covers the same distance in the same time at 60 and at 120 Hz', () => {
    const twice = 1 - (1 - easing(1000 / 120)) ** 2;
    expect(twice).toBeCloseTo(easing(1000 / 60));
  });

  it('never leaps after a long pause', () => {
    expect(easing(60_000)).toBe(easing(100));
  });
});

describe('Clock', () => {
  it('measures when told to resize, and never during a frame', () => {
    const { measure, reads } = started();
    expect(measure).toHaveBeenCalledOnce();
    expect(reads).toHaveLength(2);
    for (let i = 0; i < 30; i++) {
      scrollTo(i * 20);
      step(i * 16);
    }
    expect(measure).toHaveBeenCalledOnce();
    expect(reads).toHaveLength(2);
  });

  it('loops, and eases the head towards its target', () => {
    const { seen } = started();
    step(0);
    const first = seen.at(-1)!.head;
    expect(first).toBeCloseTo(800 * 0.62);
    scrollTo(600);
    step(16);
    const eased = seen.at(-1)!.head;
    expect(eased).toBeGreaterThan(first);
    expect(eased).toBeLessThan(first + 200);
    for (let now = 32; now < 3000; now += 16) step(now);
    expect(seen.at(-1)!.head).toBeGreaterThan(1090);
    expect(seen.at(-1)!.active).toBe('why');
  });

  it('knows how far each section is, and which are on screen', () => {
    const { clock, seen } = started();
    step(0);
    const frame = seen.at(-1)!;
    expect(clock.progress(frame, 'start')).toBeCloseTo(0.496);
    expect(clock.progress(frame, 'why')).toBe(0);
    expect(clock.progress(frame, 'open')).toBe(0);
    expect(clock.visible(frame.view, 'start')).toBe(true);
    expect(clock.visible(frame.view, 'why')).toBe(false);
  });

  it('has no loop under reduced motion, but still follows the scroll', () => {
    calm.matches = true;
    const { clock, seen } = started();
    expect(step(0)).toBe(true);
    expect(step(16)).toBe(false);
    expect(clock.progress(seen.at(-1)!, 'why')).toBe(1);
    scrollTo(1200);
    expect(step(32)).toBe(true);
    expect(seen.at(-1)!.active).toBe('why');
    expect(seen.at(-1)!.calm).toBe(true);
    expect(step(48)).toBe(false);
  });

  it('starts the loop when motion is allowed again', () => {
    calm.matches = true;
    started();
    step(0);
    calm.matches = false;
    calm.dispatchEvent(new Event('change'));
    expect([step(16), step(32), step(48)]).toEqual([true, true, true]);
  });

  it('stops while the tab is hidden', () => {
    started();
    step(0);
    hideTab(true);
    expect(step(16)).toBe(false);
    scrollTo(100);
    expect(step(32)).toBe(false);
    hideTab(false);
    expect(step(48)).toBe(true);
  });

  it('stops for good', () => {
    const { seen } = started();
    stop!();
    scrollTo(100);
    expect(step(0)).toBe(false);
    expect(seen).toEqual([]);
  });

  it('forgets a subscriber and a section', () => {
    const clock = new Clock();
    const frame = vi.fn();
    clock.add({ frame })();
    clock.section('start', document.createElement('section'))();
    stop = clock.start();
    resize();
    step(0);
    expect(frame).not.toHaveBeenCalled();
    expect(clock.spans).toEqual([]);
  });
});
