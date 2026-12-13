import type { ChatMemoryDraft } from '$lib/queries/chatMemoryDrafts';

type Listener = (draft: ChatMemoryDraft) => void;
const listeners = new Set<Listener>();

export function onMemoryDraftFinished(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notifyMemoryDraftFinished(draft: ChatMemoryDraft): void {
  for (const listener of listeners) {
    try {
      listener(draft);
    } catch {
      // An announcement must not interrupt the cache writer that found the transition.
    }
  }
}
