import { writable } from 'svelte/store';

const visibleMemoryDraftId = writable<string | null>(null);
export const visibleMemoryDraft = { subscribe: visibleMemoryDraftId.subscribe };

export function setVisibleMemoryDraft(id: string | null): void {
  visibleMemoryDraftId.set(id);
}

export function clearVisibleMemoryDraft(id: string): void {
  visibleMemoryDraftId.update((current) => (current === id ? null : current));
}
