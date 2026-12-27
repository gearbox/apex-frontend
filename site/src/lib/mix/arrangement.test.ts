import { describe, expect, it } from 'vitest';
import {
  catMix,
  mixOf,
  PART_IDS,
  REQUEST_IDS,
  REQUESTS,
  toggleBlock,
  toggleRequest,
  TRACK_IDS,
  UNTOUCHED,
  type MixState,
  type RequestId,
} from './arrangement';

const ask = (...ids: RequestId[]): MixState => ids.reduce(toggleRequest, UNTOUCHED);
const playing = (state: MixState, part: (typeof PART_IDS)[number]) =>
  TRACK_IDS.filter((track) => mixOf(state).levels[track][part] > 0);

describe('requests', () => {
  it('do what they say', () => {
    expect(PART_IDS.filter((part) => mixOf(ask('dropDrums')).levels.drums[part] > 0)).toEqual([]);
    expect(mixOf(ask('moreBass')).levels.bass.chorus).toBeGreaterThan(1);
    expect(playing(ask('voiceAlone'), 'verse')).toEqual(['voice']);
    expect(playing(ask('stringsOnly'), 'bridge')).toEqual(['strings']);
    expect(playing(ask('bigFinish'), 'last')).toEqual([...TRACK_IDS]);
    expect(mixOf(ask('oldTape')).tape).toBe(true);
  });

  it.each(REQUEST_IDS)('%s changes the part the song jumps to', (id) => {
    const { track, part, tape } = REQUESTS[id];
    if (!part) return expect(tape).toBe(true);
    const level = (state: MixState) => mixOf(state).levels[track][part];
    expect(level(ask(id))).not.toBe(level(UNTOUCHED));
  });

  it('can be taken back in any order', () => {
    const state = ask('dropDrums', 'moreBass', 'bigFinish');
    expect(mixOf(toggleRequest(state, 'dropDrums'))).toEqual(mixOf(ask('moreBass', 'bigFinish')));
    expect(mixOf(REQUEST_IDS.reduce(toggleRequest, ask(...REQUEST_IDS)))).toEqual(mixOf(UNTOUCHED));
  });
});

describe('blocks', () => {
  it('switch off and on again', () => {
    const off = toggleBlock(UNTOUCHED, 'drums', 'chorus');
    expect(mixOf(off).levels.drums.chorus).toBe(0);
    expect(mixOf(toggleBlock(off, 'drums', 'chorus')).levels.drums.chorus).toBe(1);
  });

  it('give way to a later request only where it changes something', () => {
    const byHand = toggleBlock(toggleBlock(UNTOUCHED, 'drums', 'intro'), 'drums', 'chorus');
    const state = toggleRequest(toggleBlock(byHand, 'keys', 'intro'), 'moreBass');
    expect(mixOf(state).levels).toMatchObject({
      drums: { intro: 1, chorus: 0 },
      keys: { intro: 0 },
    });
    const dropped = toggleRequest(toggleBlock(UNTOUCHED, 'drums', 'chorus'), 'bigFinish');
    expect(mixOf(toggleRequest(dropped, 'dropDrums')).levels.drums.chorus).toBe(0);
  });
});

it('the cat never leaves a part silent', () => {
  for (const luck of [0, 0.3, 0.99])
    for (const part of PART_IDS)
      expect(
        playing(
          catMix(() => luck),
          part,
        ),
      ).not.toEqual([]);
});
