import { writable, type Readable } from 'svelte/store';

const capability = writable<boolean | null>(null);
export const studioRunsAvailable: Readable<boolean | null> = { subscribe: capability.subscribe };

export function markRunsUnavailable(): void {
  capability.set(false);
}

export function markRunsAvailable(): void {
  capability.set(true);
}

export function resetStudioRunsCapability(): void {
  capability.set(null);
}
