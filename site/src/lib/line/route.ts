/**
 * The path of the line through one section, in that section's own pixels.
 *
 * The line runs down a rail in the page gutter, crosses to the section's drawing and leaves on a
 * rail again. A section must enter on the rail the previous one left on, or the line breaks at the
 * border: `ROUTES` holds that contract and `route.test.ts` checks it.
 */
import type { SectionId } from '../sections';
import { DEVICES, film, grooves, ground, loops, moth, tangle, wave, type Point } from './art';

type Rail = 'left' | 'right';

interface Route {
  readonly enter: Rail | null;
  readonly exit: Rail | null;
  readonly draw?: (width: number, bins?: Uint8Array) => Point[] | typeof DEVICES;
  /** The slot is an opaque box that the line enters and leaves, hidden while it is inside. */
  readonly through?: true;
}

export const ROUTES: Readonly<Record<SectionId, Route>> = {
  start: { enter: null, exit: 'right' },
  why: { enter: 'right', exit: 'left', draw: tangle },
  artist: { enter: 'left', exit: 'right', draw: moth },
  lyrics: { enter: 'right', exit: 'left', draw: loops },
  song: { enter: 'left', exit: 'right', draw: wave },
  film: { enter: 'right', exit: 'left', draw: film },
  release: { enter: 'left', exit: 'right', draw: grooves },
  anywhere: { enter: 'right', exit: 'left', draw: () => DEVICES },
  notes: { enter: 'left', exit: 'left' },
  mix: { enter: 'left', exit: 'left', through: true },
  open: { enter: 'left', exit: null, draw: ground },
};

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface RouteInput {
  readonly width: number;
  readonly height: number;
  /** Width of the page's side padding. The rails run through its middle. */
  readonly gutter: number;
  /** The drawing area. Required for sections with a drawing. */
  readonly slot?: Box;
  /** Where the overhead wire crosses the right rail (`start` only). */
  readonly wireY?: number;
  readonly bins?: Uint8Array;
}

/** Below this width the columns stack, and text can follow the drawing. */
const STACKED = 1030;
const PAIR = /(-?[\d.]+) (-?[\d.]+)/g;

export function routePath(id: SectionId, input: RouteInput): string {
  const { width, height, gutter, slot } = input;
  const route = ROUTES[id];
  const rail = (side: Rail): number => (side === 'left' ? gutter / 2 : width - gutter / 2);

  if (route.through) {
    if (!slot) throw unmeasured(id);
    return through(input, slot);
  }
  if (!route.draw) {
    const x = rail(route.exit ?? 'left');
    return `M${x} ${route.enter ? 0 : (input.wireY ?? 0)}L${x} ${height}`;
  }
  if (!slot) throw unmeasured(id);

  const at = ([x, y]: Point): Point => [
    slot.x + (x * slot.width) / 100,
    slot.y + (y * slot.height) / 100,
  ];
  const drawing = route.draw(width, input.bins);
  let art: string;
  let first: Point;
  let last: Point;
  if (typeof drawing === 'string') {
    const pairs = [...drawing.matchAll(PAIR)].map((m): Point => at([Number(m[1]), Number(m[2])]));
    art = drawing.replace(PAIR, (_, x, y) => at([Number(x), Number(y)]).join(' '));
    [first, last] = ends(pairs);
  } else {
    const points = drawing.map(at);
    art = points.map(([x, y]) => `L${x.toFixed(1)} ${y.toFixed(1)}`).join('');
    [first, last] = ends(points);
  }

  const from = rail(route.enter ?? 'left');
  const lead = Math.min(90, first[1]);
  const path =
    `M${from} 0L${from} ${first[1] - lead}` +
    `C${from} ${first[1]} ${from} ${first[1]} ${first[0]} ${first[1]}${art}`;
  if (!route.exit) return path;

  const to = rail(route.exit);
  const [x, y] = last;
  if (width < STACKED || slot.width > width * 0.68)
    return `${path}C${to} ${y} ${to} ${y} ${to} ${Math.min(height, y + 70)}L${to} ${height}`;
  // Two columns: go down first, then cross in the bottom padding, clear of the text.
  const cross = height - 38;
  const turn = to < x ? -1 : 1;
  return (
    `${path}C${x} ${cross} ${x} ${cross} ${x + turn * 90} ${cross}` +
    `L${to - turn * 38} ${cross}Q${to} ${cross} ${to} ${height}`
  );
}

/**
 * Down the left rail, into the box at half its height, out on the right, and back to the left rail
 * through the bottom padding. One unbroken path: a second `M` would restart the dash, and the far
 * half would start drawing together with the near one.
 */
function through({ width, height, gutter }: RouteInput, slot: Box): string {
  const left = gutter / 2;
  const right = width - gutter / 2;
  const middle = slot.y + slot.height / 2;
  const cross = height - 34;
  // Something stands to the left of the box: pass above it, then down the gap.
  const above = slot.y - 34;
  const gap = slot.x - 42;
  const enter =
    slot.x > gutter + 120
      ? `L${left} ${above - 34}Q${left} ${above} ${left + 34} ${above}` +
        `L${gap - 30} ${above}Q${gap} ${above} ${gap} ${above + 30}` +
        `L${gap} ${middle - 34}Q${gap} ${middle} ${slot.x + 6} ${middle}`
      : `L${left} ${middle - 60}C${left} ${middle} ${left} ${middle} ${slot.x + 6} ${middle}`;
  return (
    `M${left} 0${enter}L${slot.x + slot.width - 6} ${middle}` +
    `C${right} ${middle} ${right} ${middle} ${right} ${Math.min(cross - 34, middle + 60)}` +
    `L${right} ${cross - 34}Q${right} ${cross} ${right - 34} ${cross}` +
    `L${left + 30} ${cross}Q${left} ${cross} ${left} ${height}`
  );
}

const unmeasured = (id: SectionId): Error =>
  new Error(`Section "${id}" draws, but its slot was not measured`);

function ends(points: readonly Point[]): [Point, Point] {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) throw new Error('A drawing needs at least one point');
  return [first, last];
}
