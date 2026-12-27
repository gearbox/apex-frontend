/** The toy sequencer's part, said as a scene: how loud each instrument is. */
import { TRACK_IDS, type Mix, type PartId, type TrackId } from '../mix/arrangement';
import type { Scene, Stem } from './scenes';

const STEMS_OF: Readonly<Record<TrackId, Readonly<Partial<Record<Stem, number>>>>> = {
  voice: { lead: 0.9 },
  keys: { pluck: 0.55, arp: 1 },
  strings: { strings: 1, hum: 0.45 },
  bass: { bass: 0.65 },
  drums: { drum: 0.85 },
};
const LOUD = 1.3;

export function partScene({ levels, tape }: Mix, part: PartId): Scene {
  const mixed: Partial<Record<Stem, number>> = {};
  for (const track of TRACK_IDS)
    for (const [stem, level] of Object.entries(STEMS_OF[track]) as [Stem, number][])
      mixed[stem] = level * levels[track][part];
  // Loud drums bring a second layer, because volume alone is hard to hear on a phone.
  if (levels.drums[part] > LOUD) mixed.tick = 0.7;
  return tape
    ? { levels: { ...mixed, crackle: 1 }, lowpass: 1700, highpass: 260 }
    : { levels: mixed };
}
