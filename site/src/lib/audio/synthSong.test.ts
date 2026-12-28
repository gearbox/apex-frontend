import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mixOf, PART_IDS, toggleRequest, UNTOUCHED } from '../mix/arrangement';
import { partScene } from './partScene';
import { SCENES, STEMS, type Scene } from './scenes';
import { SynthSong } from './synthSong';

/** An `AudioParam` that keeps its queue, as a browser does. */
class Param {
  value = 0;
  queue: { at: number; value: number }[] = [];
  setTargetAtTime(value: number, at: number) {
    this.queue.push({ at, value });
    // Sorted by time; equal times keep the order of the calls.
    this.queue.sort((a, b) => a.at - b.at);
    return this;
  }
  cancelScheduledValues(from: number) {
    this.queue = this.queue.filter(({ at }) => at < from);
    return this;
  }
  setValueAtTime = () => this;
  linearRampToValueAtTime = () => this;
  exponentialRampToValueAtTime = () => this;
}

const node = () => ({
  gain: new Param(),
  frequency: new Param(),
  delayTime: new Param(),
  frequencyBinCount: 64,
  connect: (to: unknown) => to,
  start() {},
  stop() {},
});

/** A context whose clock the test moves. It remembers the song's own gains, in order. */
function fakeContext() {
  const gains: Param[] = [];
  const filters: Param[] = [];
  const kept = (list: Param[], pick: 'gain' | 'frequency') => () => {
    const made = node();
    list.push(made[pick]);
    return made;
  };
  return {
    currentTime: 0,
    sampleRate: 8,
    state: 'running',
    destination: {},
    gains,
    filters,
    createGain: kept(gains, 'gain'),
    createBiquadFilter: kept(filters, 'frequency'),
    createAnalyser: node,
    createDynamicsCompressor: node,
    createDelay: node,
    createOscillator: node,
    createBufferSource: node,
    createBuffer: () => ({ getChannelData: () => new Float32Array(2) }),
    resume: async () => {},
    close: async () => {},
  };
}

/** The song fills its queue every 40 ms. */
const TICK = 40;
let context: ReturnType<typeof fakeContext>;
let song: SynthSong;

function play(ms: number) {
  for (let passed = 0; passed < ms; passed += TICK) {
    context.currentTime += TICK / 1000;
    vi.advanceTimersByTime(TICK);
  }
}

/** The instruments' buses: made after the output and the echo's feedback. */
const buses = () => context.gains.slice(2, 2 + STEMS.length);
/** What will be heard once everything in the queue has happened. */
const settled = () => [
  ...buses().map((gain) => gain.queue.at(-1)!.value),
  ...context.filters.slice(0, 2).map((filter) => filter.queue.at(-1)!.value),
];
const wanted = ({ levels, lowpass = 16_000, highpass = 20 }: Scene) => [
  ...STEMS.map((stem) => levels[stem] ?? 0),
  lowpass,
  highpass,
];
const queuedAhead = () => buses().some(({ queue }) => queue.at(-1)!.at > context.currentTime);

/** Play until the next part of the sequencer is queued but not heard yet. */
function playToTheEdge() {
  for (let i = 0; i < 400 && !queuedAhead(); i++) play(TICK);
  expect(queuedAhead()).toBe(true);
}

beforeEach(() => {
  vi.useFakeTimers();
  context = fakeContext();
  song = new SynthSong(context as unknown as AudioContext);
});

afterEach(() => {
  song.stop();
  vi.useRealTimers();
});

describe('SynthSong', () => {
  it('queues the next part of the sequencer ahead of time', async () => {
    await song.start('mix');
    playToTheEdge();
    const next = settled();
    expect(PART_IDS.map((part) => wanted(partScene(mixOf(UNTOUCHED), part)))).toContainEqual(next);
  });

  it('forgets a queued part when the visitor leaves the sequencer', async () => {
    await song.start('mix');
    playToTheEdge();
    song.enter('lyrics');
    expect(settled()).toEqual(wanted(SCENES.lyrics));
    play(1000);
    expect(settled()).toEqual(wanted(SCENES.lyrics));
  });

  it('forgets a queued part when the mix changes', async () => {
    await song.start('mix');
    playToTheEdge();
    song.setMix(mixOf(toggleRequest(UNTOUCHED, 'dropDrums')));
    const drums = buses()[STEMS.indexOf('drum')]!;
    expect(drums.queue.at(-1)!.value).toBe(0);
    play(400);
    expect(drums.queue.at(-1)!.value).toBe(0);
  });
});
