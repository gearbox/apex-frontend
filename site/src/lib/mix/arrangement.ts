/**
 * The toy sequencer's song: five tracks, five parts, and one level for each pair.
 *
 * A request is a function on the base arrangement, never on the current one. So any request can be
 * taken back on its own, in any order, and nothing is left behind.
 */
export const TRACK_IDS = ['voice', 'keys', 'strings', 'bass', 'drums'] as const;
export type TrackId = (typeof TRACK_IDS)[number];

export const PART_IDS = ['intro', 'verse', 'chorus', 'bridge', 'last'] as const;
export type PartId = (typeof PART_IDS)[number];

export const REQUEST_IDS = [
  'dropDrums',
  'moreBass',
  'voiceAlone',
  'stringsOnly',
  'bigFinish',
  'oldTape',
] as const;
export type RequestId = (typeof REQUEST_IDS)[number];

type Levels = Record<TrackId, Record<PartId, number>>;
type Block = `${TrackId}:${PartId}`;

/** What is heard. 0 is silent, 1 is the normal level. */
export interface Mix {
  readonly levels: Readonly<Record<TrackId, Readonly<Record<PartId, number>>>>;
  readonly tape: boolean;
}

/** What the visitor did: requests in the order they were made, and blocks set by hand. */
export interface MixState {
  readonly requests: readonly RequestId[];
  readonly blocks: Readonly<Partial<Record<Block, number>>>;
}

interface Request {
  /** The track its line runs to. */
  readonly track: TrackId;
  /** The part where the change is easiest to hear. */
  readonly part?: PartId;
  readonly tape?: true;
  apply?(levels: Levels): void;
}

export const UNTOUCHED: MixState = { requests: [], blocks: {} };

const row = (...levels: [number, number, number, number, number]): Record<PartId, number> => ({
  intro: levels[0],
  verse: levels[1],
  chorus: levels[2],
  bridge: levels[3],
  last: levels[4],
});

const base = (): Levels => ({
  voice: row(0, 1, 1, 0, 1),
  keys: row(1, 1, 1, 0, 1),
  strings: row(1, 0, 1, 1, 0),
  bass: row(0, 1, 1, 1, 1),
  drums: row(0, 0, 1, 1, 1),
});

const solo = (levels: Levels, track: TrackId, part: PartId, level: number): void => {
  for (const id of TRACK_IDS) levels[id][part] = id === track ? level : 0;
};

export const REQUESTS: Readonly<Record<RequestId, Request>> = {
  dropDrums: {
    track: 'drums',
    part: 'chorus',
    apply: (levels) => void (levels.drums = row(0, 0, 0, 0, 0)),
  },
  moreBass: {
    track: 'bass',
    part: 'chorus',
    apply: (levels) => {
      for (const part of PART_IDS) levels.bass[part] *= 1.9;
    },
  },
  voiceAlone: {
    track: 'voice',
    part: 'verse',
    apply: (levels) => solo(levels, 'voice', 'verse', 1.2),
  },
  stringsOnly: {
    track: 'strings',
    part: 'bridge',
    apply: (levels) => solo(levels, 'strings', 'bridge', 1.3),
  },
  bigFinish: {
    track: 'strings',
    part: 'last',
    apply: (levels) => {
      for (const track of TRACK_IDS) levels[track].last = 1.5;
    },
  },
  oldTape: { track: 'keys', tape: true },
};

export function mixOf({ requests, blocks }: MixState): Mix {
  const levels = base();
  for (const id of requests) REQUESTS[id].apply?.(levels);
  for (const track of TRACK_IDS)
    for (const part of PART_IDS)
      levels[track][part] = blocks[`${track}:${part}`] ?? levels[track][part];
  return { levels, tape: requests.some((id) => REQUESTS[id].tape) };
}

/** Make a request, or take it back. It wins over blocks set by hand, but only where it changes something. */
export function toggleRequest(state: MixState, id: RequestId): MixState {
  const requests = state.requests.includes(id)
    ? state.requests.filter((other) => other !== id)
    : [...state.requests, id];
  const before = mixOf({ ...UNTOUCHED, requests: state.requests }).levels;
  const after = mixOf({ ...UNTOUCHED, requests }).levels;
  const blocks = { ...state.blocks };
  for (const track of TRACK_IDS)
    for (const part of PART_IDS)
      if (before[track][part] !== after[track][part]) delete blocks[`${track}:${part}`];
  return { requests, blocks };
}

export function toggleBlock(state: MixState, track: TrackId, part: PartId): MixState {
  const level = mixOf(state).levels[track][part] > 0 ? 0 : 1;
  return { ...state, blocks: { ...state.blocks, [`${track}:${part}`]: level } };
}

/** The cat's mix: any block may be on or off, but no part is silent. */
export function catMix(random: () => number = Math.random): MixState {
  const blocks: Partial<Record<Block, number>> = {};
  for (const part of PART_IDS) {
    const playing = TRACK_IDS.filter(() => random() > 0.45);
    for (const track of TRACK_IDS)
      blocks[`${track}:${part}`] = (playing.length ? playing : ['bass']).includes(track) ? 1 : 0;
  }
  return { requests: [], blocks };
}
