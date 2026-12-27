/** One arrangement per section: how loud each instrument is, and the tone of the whole mix. */
import type { SectionId } from '../sections';

export const STEMS = [
  'hum',
  'strings',
  'pluck',
  'arp',
  'lead',
  'bass',
  'drum',
  'tick',
  'crackle',
] as const;
export type Stem = (typeof STEMS)[number];

export interface Scene {
  readonly levels: Readonly<Partial<Record<Stem, number>>>;
  /** Low-pass and high-pass corner in Hz. */
  readonly lowpass?: number;
  readonly highpass?: number;
}

/** `mix` has no scene of its own: what plays there is the visitor's arrangement (`partScene`). */
export const SCENES: Readonly<Record<Exclude<SectionId, 'mix'>, Scene>> = {
  start: { levels: { hum: 0.9, pluck: 0.5 } },
  // Scattered and muffled, as if through a wall.
  why: { levels: { hum: 0.5, pluck: 0.7, tick: 0.35, crackle: 0.7 }, lowpass: 700 },
  artist: { levels: { lead: 0.8, strings: 0.5 } },
  lyrics: { levels: { arp: 2.4, tick: 1.1 } },
  song: { levels: { strings: 0.6, lead: 0.85, bass: 0.9, drum: 1, pluck: 0.4 } },
  film: { levels: { hum: 1.1, strings: 1.7 } },
  release: { levels: { drum: 0.7, bass: 0.9, pluck: 0.9, crackle: 1 }, lowpass: 2400 },
  // The band through a small phone speaker.
  anywhere: {
    levels: { drum: 0.9, arp: 1, bass: 0.8, lead: 0.6 },
    highpass: 700,
    lowpass: 4200,
  },
  notes: { levels: { pluck: 1.1, lead: 0.35 } },
  open: { levels: { strings: 0.7, lead: 0.9, bass: 0.9, drum: 1, arp: 0.6, pluck: 0.4 } },
};
