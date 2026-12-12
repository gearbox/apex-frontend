import { STUDIO_LIMITS } from '$lib/studio/limits';
import { deriveOneLineTitle } from '$lib/studio/text';
import * as m from '$paraglide/messages';

export const RUN_BRIEF_MAX = 4000;

export function selectedTextWithin(root: Element | null, selection: Selection | null): string {
  if (!root || !selection?.anchorNode || !selection.focusNode) return '';
  if (!root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return '';
  const selected = selection.toString();
  return selected.trim() ? selected : '';
}

export function trackIdeaExcerpt(
  content: string,
  selected: string,
): { text: string; fromSelection: boolean } {
  return selected.trim()
    ? { text: selected, fromSelection: true }
    : { text: content, fromSelection: false };
}

export function trackIdeaTitle(excerpt: string): string {
  return (
    deriveOneLineTitle(excerpt, STUDIO_LIMITS.trackTitle) || m.studio_chat_track_idea_untitled()
  );
}

export function exceedsBrief(text: string): boolean {
  return Array.from(text).length > RUN_BRIEF_MAX;
}
