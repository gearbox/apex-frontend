import type { components } from '$lib/api/types';
import { STUDIO_LIMITS } from './limits';
import { normalizeBlock, normalizeText } from './normalize';
import { codePointLength } from './text';

type ReleaseTextField = 'caption' | 'story';
interface ReleaseTextForm {
  caption: string;
  story: string;
}
interface ReleaseTextIssue {
  field: ReleaseTextField;
  code: 'too_long' | 'invalid_character';
}
interface ReleaseTextSnapshot {
  caption: string | null;
  story: string | null;
}

export function releaseTextIssues(form: ReleaseTextForm): ReleaseTextIssue[] {
  const issues: ReleaseTextIssue[] = [];
  const caption = normalizeText(form.caption);
  const story = normalizeBlock(form.story) ?? '';
  if (codePointLength(caption) > STUDIO_LIMITS.trackCaption)
    issues.push({ field: 'caption', code: 'too_long' });
  if (caption.includes('\u0000')) issues.push({ field: 'caption', code: 'invalid_character' });
  if (codePointLength(story) > STUDIO_LIMITS.trackStory)
    issues.push({ field: 'story', code: 'too_long' });
  if (story.includes('\u0000')) issues.push({ field: 'story', code: 'invalid_character' });
  return issues;
}

export function releaseTextPatch(
  snapshot: ReleaseTextSnapshot,
  form: ReleaseTextForm,
): components['schemas']['TrackPatch'] {
  const caption = normalizeText(form.caption) || null;
  const story = normalizeBlock(form.story);
  return {
    ...(caption !== (normalizeText(snapshot.caption ?? '') || null) ? { caption } : {}),
    ...(story !== normalizeBlock(snapshot.story) ? { story } : {}),
  };
}
