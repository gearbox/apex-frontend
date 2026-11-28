import { writable } from 'svelte/store';

const visibleTrackId = writable<string | null>(null);
export const visibleTrack = { subscribe: visibleTrackId.subscribe };

export function setVisibleTrack(trackId: string | null): void {
  visibleTrackId.set(trackId);
}

export function clearVisibleTrack(trackId: string): void {
  visibleTrackId.update((current) => (current === trackId ? null : current));
}
