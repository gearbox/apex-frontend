/**
 * The page's song, played by oscillators: four bars in D minor at 84 bpm, scheduled a moment ahead.
 * Nothing is downloaded. Every instrument always plays; the scene, or the visitor's mix, decides which ones are heard.
 */
import { seeded } from '../line/random';
import { mixOf, UNTOUCHED, type Mix, type PartId } from '../mix/arrangement';
import type { SectionId } from '../sections';
import type { PageAudio } from './pageAudio';
import { PartClock } from './partClock';
import { partScene } from './partScene';
import { SCENES, STEMS, type Scene, type Stem } from './scenes';

const STEP = 60 / 84 / 4;
const AHEAD = 0.16;
const TICK_MS = 40;
const FADE = 0.12;
/** Parts of the toy sequencer change on the beat, so they change fast. */
const CUT = 0.03;
/** Entering the sequencer starts with the full band. */
const FIRST_PART: PartId = 'chorus';
const BELL_GAP = 1.2;
const OPEN = { lowpass: 16_000, highpass: 20 };

const CHORDS = [
  [50, 57, 65],
  [46, 58, 62],
  [53, 57, 60],
  [48, 55, 64],
] as const;
const PLUCK = [74, 0, 0, 77, 0, 0, 76, 0, 72, 0, 0, 74, 0, 69, 0, 0];
/** Step → [note, length in steps]. */
const LEAD = new Map([
  [0, [69, 7]],
  [8, [72, 4]],
  [12, [74, 4]],
  [16, [74, 10]],
  [26, [70, 5]],
  [32, [72, 7]],
  [40, [69, 7]],
  [48, [67, 6]],
  [54, [64, 4]],
  [58, [67, 6]],
] as const);

const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

interface Tone {
  type: OscillatorType;
  frequency: number;
  at: number;
  length: number;
  volume: number;
  cutoff: number;
  attack?: number;
}

export class SynthSong implements PageAudio {
  readonly #context: AudioContext;
  readonly #out: GainNode;
  readonly #lowpass: BiquadFilterNode;
  readonly #highpass: BiquadFilterNode;
  readonly #analyser: AnalyserNode;
  readonly #bins: Uint8Array<ArrayBuffer>;
  readonly #buses: Readonly<Record<Stem, GainNode>>;
  readonly #noise: AudioBuffer;
  #timer: ReturnType<typeof setInterval> | undefined;
  #step = 0;
  #next = 0;
  #lastBell = -Infinity;
  #mix: Mix = mixOf(UNTOUCHED);
  /** Set while the `mix` section is on screen. */
  #parts: PartClock | undefined;

  constructor(context = new AudioContext()) {
    this.#context = context;
    this.#out = this.#gain(0.8);
    this.#lowpass = this.#filter('lowpass', OPEN.lowpass);
    this.#highpass = this.#filter('highpass', OPEN.highpass);
    this.#analyser = context.createAnalyser();
    this.#analyser.fftSize = 128;
    this.#bins = new Uint8Array(this.#analyser.frequencyBinCount);
    this.#out
      .connect(this.#highpass)
      .connect(this.#lowpass)
      .connect(context.createDynamicsCompressor())
      .connect(this.#analyser)
      .connect(context.destination);

    const echo = context.createDelay(1);
    echo.delayTime.value = STEP * 3;
    const feedback = this.#gain(0.36);
    echo.connect(feedback).connect(echo);
    echo.connect(this.#out);
    this.#buses = Object.fromEntries(
      STEMS.map((stem) => {
        const bus = this.#gain(0);
        bus.connect(this.#out);
        if (stem === 'pluck' || stem === 'lead') bus.connect(echo);
        return [stem, bus];
      }),
    ) as Record<Stem, GainNode>;

    this.#noise = context.createBuffer(1, context.sampleRate / 4, context.sampleRate);
    const samples = this.#noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  }

  async start(section: SectionId): Promise<void> {
    // Without this, an iPhone with its ring switch on silent plays nothing.
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    this.#arrange(section);
    await this.#context.resume();
    this.#next = this.#context.currentTime + 0.08;
    this.#timer = setInterval(() => this.#fill(this.#context.currentTime + AHEAD), TICK_MS);
  }

  enter(section: SectionId): void {
    this.#arrange(section);
    const now = this.#context.currentTime;
    if (now - this.#lastBell > BELL_GAP) {
      this.#lastBell = now;
      this.#bell(now + 0.02);
      this.#bell(now + 0.19);
    }
  }

  setMix(mix: Mix, from?: PartId): void {
    this.#mix = mix;
    if (!this.#parts) return;
    if (from) this.#parts.jump(from);
    this.#apply(partScene(mix, this.#parts.part), this.#context.currentTime, CUT);
  }

  position(): number {
    return this.#parts?.position(this.#context.currentTime) ?? 0;
  }

  meow(): void {
    const at = this.#context.currentTime + 0.02;
    const pitch = this.#tone(null, {
      type: 'sawtooth',
      frequency: 620,
      at,
      length: 0.42,
      volume: 0.2,
      cutoff: 1900,
      attack: 0.06,
    });
    pitch.linearRampToValueAtTime(880, at + 0.13);
    pitch.linearRampToValueAtTime(520, at + 0.4);
  }

  bins(): Uint8Array {
    this.#analyser.getByteFrequencyData(this.#bins);
    return this.#bins;
  }

  stop(): void {
    clearInterval(this.#timer);
    if (this.#context.state !== 'closed') void this.#context.close();
  }

  #arrange(section: SectionId): void {
    const now = this.#context.currentTime;
    if (section === 'mix') {
      this.#parts ??= new PartClock(STEP, this.#step, FIRST_PART);
      this.#apply(partScene(this.#mix, this.#parts.part), now, FADE);
    } else {
      this.#parts = undefined;
      this.#apply(SCENES[section], now, FADE);
    }
  }

  /**
   * Play `scene` from `at` on. The sequencer queues its next part a moment ahead, so whatever is
   * queued after `at` belongs to an older choice, and would win if it stayed.
   */
  #apply(scene: Scene, at: number, fade: number): void {
    const { levels, lowpass = OPEN.lowpass, highpass = OPEN.highpass } = scene;
    const set = (param: AudioParam, value: number) =>
      param.cancelScheduledValues(at).setTargetAtTime(value, at, fade);
    for (const stem of STEMS) set(this.#buses[stem].gain, levels[stem] ?? 0);
    set(this.#lowpass.frequency, lowpass);
    set(this.#highpass.frequency, highpass);
  }

  /** Schedule every step that starts before `until`. */
  #fill(until: number): void {
    // After a stall (a throttled tab), carry on from now instead of playing the backlog at once.
    if (this.#next < this.#context.currentTime) this.#next = this.#context.currentTime;
    for (; this.#next < until; this.#next += STEP, this.#step++) {
      const part = this.#parts?.tick(this.#next, this.#step);
      if (part) this.#apply(partScene(this.#mix, part), this.#next, CUT);
      this.#play(this.#step % 64);
    }
  }

  #play(i: number): void {
    const at = this.#next;
    const beat = i % 16;
    const chord = CHORDS[Math.floor(i / 16)]!;
    const saw = { type: 'sawtooth', at } as const;
    const triangle = { type: 'triangle', at } as const;

    if (beat === 0) {
      [38, 45, 57].forEach((note, k) =>
        this.#tone('hum', {
          ...saw,
          frequency: hz(note) * (1 + k * 0.002),
          length: STEP * 18,
          volume: 0.13,
          cutoff: 520 + 260 * k,
          attack: 0.4,
        }),
      );
      for (const note of chord)
        for (const detune of [0.997, 1.004])
          this.#tone('strings', {
            ...saw,
            frequency: hz(note + 12) * detune,
            length: STEP * 17,
            volume: 0.085,
            cutoff: 2100,
            attack: 0.35,
          });
    }

    if (PLUCK[beat] && !(i > 47 && beat > 8)) {
      const note = PLUCK[(beat + (i > 31 ? 3 : 0)) % 16] || 69;
      this.#tone('pluck', {
        ...triangle,
        frequency: hz(note),
        length: 0.55,
        volume: 0.26,
        cutoff: 3000,
      });
    }

    const degree = chord[[0, 1, 2, 1][i % 4]!]!;
    this.#tone('arp', {
      type: 'square',
      at,
      frequency: hz(degree + (beat % 8 > 3 ? 24 : 12)),
      length: 0.13,
      volume: 0.1,
      cutoff: 2600,
    });

    const sung = LEAD.get(i as Parameters<typeof LEAD.get>[0]);
    if (sung) this.#sing(sung[0], at, sung[1] * STEP);

    if (beat === 0 || beat === 7 || beat === 10) {
      const length = STEP * (beat ? 2.6 : 6);
      this.#tone('bass', {
        type: 'sine',
        at,
        frequency: hz(chord[0] - 12),
        length,
        volume: 0.5,
        cutoff: 400,
      });
      // An octave up, for speakers that can't play the note above.
      this.#tone('bass', { ...saw, frequency: hz(chord[0]), length, volume: 0.24, cutoff: 700 });
    }

    if (beat === 0 || beat === 6 || beat === 10) {
      this.#tone('drum', {
        type: 'sine',
        at,
        frequency: 130,
        length: 0.26,
        volume: 0.85,
        cutoff: 900,
      }).exponentialRampToValueAtTime(44, at + 0.12);
      this.#tone('drum', {
        ...triangle,
        frequency: 320,
        length: 0.04,
        volume: 0.35,
        cutoff: 2500,
      });
    }
    if (beat === 4 || beat === 12 || i === 63) {
      this.#hiss('drum', at, 0.19, 0.6, 1300);
      this.#tone('drum', { ...triangle, frequency: 190, length: 0.1, volume: 0.35, cutoff: 1800 });
    }
    if (beat % 2 === 0 || seeded(i) > 0.7)
      this.#hiss('drum', at, 0.045, 0.16 + 0.12 * seeded(i + 9), 7000);

    if (seeded(i + 40) > 0.42) {
      this.#hiss('tick', at, 0.022, 0.55, 2600);
      this.#tone('tick', {
        type: 'square',
        at,
        frequency: 1300 + 500 * seeded(i),
        length: 0.018,
        volume: 0.14,
        cutoff: 5000,
        attack: 0.001,
      });
    }
    for (let n = 0; n < 3; n++)
      if (Math.random() > 0.5)
        this.#hiss('crackle', at + Math.random() * STEP, 0.008, 0.15 + 0.4 * Math.random(), 1800);
  }

  #sing(note: number, at: number, length: number): void {
    const vibrato = this.#context.createOscillator();
    const depth = this.#gain(hz(note) * 0.011);
    vibrato.frequency.value = 5.2;
    vibrato.connect(depth);
    const partials = [
      { type: 'triangle', ratio: 1, volume: 0.34, cutoff: 2400 },
      { type: 'sawtooth', ratio: 1.003, volume: 0.15, cutoff: 1150 },
      { type: 'sine', ratio: 2, volume: 0.09, cutoff: 4000 },
    ] as const;
    for (const { ratio, ...tone } of partials)
      depth.connect(
        this.#tone('lead', { ...tone, frequency: hz(note) * ratio, at, length, attack: 0.14 }),
      );
    vibrato.start(at + 0.25);
    vibrato.stop(at + Math.max(length, 0.3));
  }

  #bell(at: number): void {
    for (const [frequency, volume] of [
      [1568, 0.16],
      [2349, 0.08],
      [4186, 0.04],
    ] as const)
      this.#tone(null, {
        type: 'sine',
        frequency,
        at,
        length: 0.9,
        volume,
        cutoff: 9000,
        attack: 0.003,
      });
  }

  /** Play one note and return its pitch, for slides and vibrato. */
  #tone(stem: Stem | null, tone: Tone): AudioParam {
    const { at, length, attack = 0.01 } = tone;
    const oscillator = this.#context.createOscillator();
    oscillator.type = tone.type;
    oscillator.frequency.value = tone.frequency;
    const envelope = this.#envelope(at, attack, length, tone.volume);
    oscillator
      .connect(this.#filter('lowpass', tone.cutoff))
      .connect(envelope)
      .connect(stem ? this.#buses[stem] : this.#out);
    oscillator.start(at);
    oscillator.stop(at + length + 0.05);
    return oscillator.frequency;
  }

  #hiss(stem: Stem, at: number, length: number, volume: number, highpass: number): void {
    const source = this.#context.createBufferSource();
    source.buffer = this.#noise;
    source
      .connect(this.#filter('highpass', highpass))
      .connect(this.#envelope(at, 0.001, length, volume))
      .connect(this.#buses[stem]);
    source.start(at);
    source.stop(at + length);
  }

  #envelope(at: number, attack: number, length: number, volume: number): GainNode {
    const node = this.#gain(0);
    node.gain.setValueAtTime(0.0001, at);
    node.gain.linearRampToValueAtTime(volume, at + attack);
    node.gain.exponentialRampToValueAtTime(0.0001, at + length);
    return node;
  }

  #gain(value: number): GainNode {
    const node = this.#context.createGain();
    node.gain.value = value;
    return node;
  }

  #filter(type: BiquadFilterType, frequency: number): BiquadFilterNode {
    const node = this.#context.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    return node;
  }
}
