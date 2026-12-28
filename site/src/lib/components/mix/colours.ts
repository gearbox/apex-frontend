/** Each track's colour, the same on its request, its blocks and its lines. */
import type { TrackId } from '../../mix/arrangement';

export const TRACK_COLOURS: Readonly<Record<TrackId, string>> = {
  voice: 'var(--ember)',
  keys: 'var(--lamp)',
  strings: 'var(--dawn)',
  bass: 'var(--rose)',
  drums: 'var(--bone)',
};
