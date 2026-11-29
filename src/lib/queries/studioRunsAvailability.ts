import { writable, type Readable } from 'svelte/store';
import { ApiRequestError } from '$lib/api/errors';

const capability = writable<boolean | null>(null);
export const studioRunsAvailable: Readable<boolean | null> = { subscribe: capability.subscribe };

/** Planner runs are off: the run routes answer a plain `404 not_found` (contract §11). */
export function isRunsFeatureOff(error: unknown): boolean {
  return (
    error instanceof ApiRequestError && error.status_code === 404 && error.error === 'not_found'
  );
}

export function markRunsUnavailable(): void {
  capability.set(false);
}

export function markRunsAvailable(): void {
  capability.set(true);
}

export function resetStudioRunsCapability(): void {
  capability.set(null);
}
