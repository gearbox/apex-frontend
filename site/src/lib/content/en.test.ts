import { expect, it } from 'vitest';
import { PART_IDS, TRACK_IDS } from '../mix/arrangement';
import { copy } from './en';

const words = (value: unknown): string[] => {
  if (typeof value === 'string') return [value];
  if (typeof value === 'object' && value) return Object.values(value).flatMap(words);
  return [];
};

it('never shows the internal project name or an empty text', () => {
  const all = words(copy);
  expect(all.length).toBeGreaterThan(60);
  expect(all.filter((text) => /\bapex\b/i.test(text) || !text.trim())).toEqual([]);
});

it('keeps every reply of the toy sequencer on one line of a phone', () => {
  const { requests, cat, reset, replies, tracks, partNames } = copy.mix;
  const all = [
    ...Object.values(requests).map(({ reply }) => reply),
    ...[cat.reply, reset.reply, replies.idle, replies.undone],
    ...TRACK_IDS.flatMap((track) =>
      PART_IDS.map((part) => replies.block(tracks[track], false, partNames[part])),
    ),
  ];
  expect(all.filter((reply) => reply.length > 30)).toEqual([]);
});
