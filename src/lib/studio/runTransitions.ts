import type { StudioRun } from './runs';

export type FinishedRun = Pick<StudioRun, 'id' | 'track_id' | 'kind' | 'status'> & {
  finished_at?: string | null;
};

type RunFinishedListener = (run: FinishedRun) => void;

const listeners = new Set<RunFinishedListener>();

export function onRunFinished(listener: RunFinishedListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The only trigger for announcing a finished run. The run cache writers call it when they see a
 * run finish; the Activity store dedupes by run id, in storage or in the tab's session copy.
 */
export function notifyRunFinished(run: FinishedRun): void {
  for (const listener of listeners) {
    try {
      listener(run);
    } catch {
      // A failed announcement must never break the cache reconciliation that found the run.
    }
  }
}
