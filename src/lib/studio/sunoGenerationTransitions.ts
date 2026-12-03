import type { components } from '$lib/api/types';

export type FinishedSunoGeneration = Pick<
  components['schemas']['SunoGenerationOut'],
  'id' | 'track_id' | 'status' | 'error_code' | 'detail'
> & {
  songs: Array<Pick<components['schemas']['SunoSongVersionOut'], 'id' | 'status'>>;
};

type SunoGenerationFinishedListener = (generation: FinishedSunoGeneration) => void;
const listeners = new Set<SunoGenerationFinishedListener>();

export function onSunoGenerationFinished(listener: SunoGenerationFinishedListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notifySunoGenerationFinished(generation: FinishedSunoGeneration): void {
  for (const listener of listeners) {
    try {
      listener(generation);
    } catch {
      // Announcements must not interrupt the cache writer that found the transition.
    }
  }
}
