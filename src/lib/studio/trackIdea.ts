import { STUDIO_LIMITS } from '$lib/studio/limits';
import { deriveOneLineTitle } from '$lib/studio/text';
import * as m from '$paraglide/messages';

export function trackIdeaTitle(excerpt: string): string {
  return (
    deriveOneLineTitle(excerpt, STUDIO_LIMITS.trackTitle) || m.studio_chat_track_idea_untitled()
  );
}

export function exceedsBrief(text: string): boolean {
  return Array.from(text).length > STUDIO_LIMITS.runBrief;
}
