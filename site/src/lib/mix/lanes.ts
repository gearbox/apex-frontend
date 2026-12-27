/**
 * The paths of the toy sequencer, in the pixels of its box: the page's one line, split in five, and
 * the line that a request sends to its track.
 */
import { PART_IDS, TRACK_IDS, type Mix, type PartId, type TrackId } from './arrangement';

/** Measured once per resize. Blocks are equal, so the first one is enough. */
export interface Lanes {
  readonly width: number;
  readonly height: number;
  /** Left edge of the first block, and the distance from one block to the next. */
  readonly left: number;
  readonly step: number;
  /** Middle of the first lane, and the distance from one lane to the next. */
  readonly top: number;
  readonly gap: number;
  /** Width of the strips where the line splits and joins. */
  readonly fan: number;
}

export interface Motion {
  /** Seconds. Stays 0 while nothing plays, and under reduced motion. */
  readonly time: number;
  readonly tape: boolean;
}

type Wave = (u: number, time: number) => number;
const { abs, asin, max, PI, sin } = Math;

const WAVES: Readonly<Record<TrackId, Wave>> = {
  voice: (u, t) => sin(u * 9 + t * 5) * (0.75 + 0.25 * sin(u * 23)),
  keys: (u, t) => asin(sin(u * 40 + t * 9)) / (PI / 2),
  strings: (u, t) => 0.6 * sin(u * 5 + t * 2) + 0.3 * sin(u * 60),
  bass: (u, t) => sin(u * 15 + t * 6),
  drums: (u, t) => (sin(u * 62) > 0 ? 1 : -1) * abs(sin(u * 12.6 + t * 4)) ** 5,
};

export const laneY = (lanes: Lanes, track: TrackId): number =>
  lanes.top + lanes.gap * TRACK_IDS.indexOf(track);

/** Where a request's line ends: the middle of the block it is about. */
export const blockPoint = (lanes: Lanes, track: TrackId, part: PartId = 'intro') => ({
  x: lanes.left + lanes.step * (PART_IDS.indexOf(part) + 0.5),
  y: laneY(lanes, track),
});

/** One lane. A silent block runs flat, and a loud one swings wider. */
export function lanePath(
  track: TrackId,
  lanes: Lanes,
  levels: Mix['levels'][TrackId],
  { time, tape }: Motion,
): string {
  const { width, height, left, step, gap, fan } = lanes;
  const y = laneY(lanes, track);
  const middle = height / 2;
  const right = left + step * PART_IDS.length;
  const samples = step < 80 ? 16 : 34;
  let path = `M0 ${middle}C${fan * 0.7} ${middle} ${fan * 0.3} ${y} ${fan} ${y}L${left} ${y}`;
  PART_IDS.forEach((part, column) => {
    for (let i = 1; i <= samples; i++) {
      const u = i / samples;
      const fade = max(0, sin(PI * u)) ** 0.6;
      const swing = WAVES[track](u + column, time) * fade * levels[part] * gap * 0.24;
      const wobble = tape ? 2.4 * sin(column * 5 + u * 14 + time * 3) : 0;
      path += `L${(left + step * (column + u)).toFixed(1)} ${(y + swing + wobble).toFixed(1)}`;
    }
  });
  return path + `C${right + fan * 0.7} ${y} ${right + fan * 0.3} ${middle} ${width} ${middle}`;
}

interface Rect {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** From a request to its block. Sideways when the box is beside the list, down when it is below. */
export function flightPath(from: Rect, to: { x: number; y: number }, boxLeft: number): string {
  if (boxLeft > from.right) {
    const y = (from.top + from.bottom) / 2;
    return `M${from.right} ${y}C${from.right + 120} ${y} ${to.x - 170} ${to.y} ${to.x} ${to.y}`;
  }
  const x = (from.left + from.right) / 2;
  const middle = (from.bottom + to.y) / 2;
  return `M${x} ${from.bottom}C${x} ${middle + 30} ${to.x} ${middle - 30} ${to.x} ${to.y}`;
}
