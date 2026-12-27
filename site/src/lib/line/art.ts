/**
 * What the line draws inside a section's slot, in slot units (0–100 on both axes).
 * Every drawing starts on the side the line enters from (see `route.ts`).
 */
import { seeded } from './random';

export type Point = readonly [x: number, y: number];

const TAU = 2 * Math.PI;
const NARROW = 700;

const series = <T>(count: number, make: (index: number) => T): T[] =>
  Array.from({ length: count }, (_, index) => make(index));

export const tangle = (): Point[] =>
  series(420, (i) => {
    const u = (i / 419) * 15.2;
    return [
      50 + 47 * Math.cos(2.07 * u) * (1 - 0.18 * Math.sin(u)),
      50 + 45 * Math.sin(3.11 * u) * Math.cos(0.31 * u),
    ];
  });

/** Temple Fay's butterfly curve: one closed line that happens to be a moth. */
export function moth(): Point[] {
  const raw = series(950, (i): Point => {
    const t = (i / 949) * 6 * TAU;
    const r = Math.exp(Math.cos(t)) - 2 * Math.cos(4 * t) - Math.sin(t / 12) ** 5;
    return [Math.sin(t) * r, -Math.cos(t) * r];
  });
  const ys = raw.map(([, y]) => y);
  const top = Math.min(...ys);
  const height = Math.max(...ys) - top;
  const width = 2 * Math.max(...raw.map(([x]) => Math.abs(x)));
  const scale = 96 / Math.max(height, width);
  return raw.map(([x, y]) => [50 + x * scale, 6 + (y - top) * scale]);
}

/** Handwriting without letters. Fewer, larger loops on a phone. */
export function loops(width: number): Point[] {
  const [turns, words] = width < NARROW ? [15, 9] : [34, 19];
  const steps = turns * 22;
  return series(steps + 1, (i) => {
    const u = i / steps;
    const angle = u * turns * TAU;
    const word = Math.min(1, Math.abs(Math.sin(u * words)) * 1.7);
    const size = 0.55 + 0.45 * seeded(Math.floor(u * turns));
    return [
      100 - 100 * u + (71.4 / turns) * Math.sin(angle) * word,
      52 - 34 * word * Math.cos(angle) * size,
    ];
  });
}

/** The waveform's outline: how tall it may be at `u` (0–1) along the way. */
export const envelope = (u: number): number =>
  Math.sin(Math.PI * u) ** 0.7 * (0.35 + 0.65 * Math.abs(Math.sin(u * 11))) || 0;

/** The waveform. `bins` (0–255 per bin) makes it follow the sound that is playing. */
export function wave(width: number, bins?: Uint8Array): Point[] {
  const peaks = width < NARROW ? 84 : 190;
  return series(peaks + 1, (i) => {
    const u = i / peaks;
    const bin = bins?.[Math.floor(seeded(i) * 40 + 2)];
    const level = bin === undefined ? 0.45 + 0.55 * seeded(i) : 0.25 + (1.1 * bin) / 255;
    return [100 * u, 50 + (i % 2 ? 47 : -47) * Math.min(1, envelope(u) * level)];
  });
}

export const film = (): Point[] => [
  [100, 50],
  [0, 50],
];

/** Record grooves, then the tone arm. */
export const grooves = (): Point[] => [
  ...series(700, (i): Point => {
    const u = i / 699;
    const angle = Math.PI + u * 8.7 * TAU;
    const radius = 48 - 29 * u;
    return [50 + radius * Math.cos(angle), 50 + radius * Math.sin(angle)];
  }),
  [86, 78],
  [98, 97],
];

export const ground = (): Point[] => [
  [0, 100],
  [100, 100],
];

/** A phone, then the laptop behind it. Drawn as commands because the corners are round. */
export const DEVICES =
  'L94 72L94 42Q94 38 91 38L75 38Q72 38 72 42L72 90Q72 94 75 94L91 94Q94 94 94 90L94 42Q94 38 91 38L82 38L82 20Q82 16 79 16L15 16Q12 16 12 20L12 84L72 84L2 84L2 88L72 88L2 88';
