import type { StudioValidationIssue } from '$lib/studio/formErrors';
import { normalizeText } from '$lib/studio/normalize';
import { STUDIO_LIMITS } from '$lib/studio/limits';

export const AUDIO_LABEL_MAX = STUDIO_LIMITS.audioLabel;

/** NFC, trim and collapse whitespace; a blank label is represented as null. */
export function normalizeAudioLabel(raw: string): string | null {
  return normalizeText(raw) || null;
}

/** Match the server's normalized audio-label length and reserved-character checks. */
export function audioLabelIssue(raw: string): StudioValidationIssue | null {
  const normalized = normalizeAudioLabel(raw);
  if (!normalized) return null;
  if (Array.from(normalized).length > AUDIO_LABEL_MAX) {
    return { path: 'label', code: 'too_long_after_normalization' };
  }
  if (normalized.includes('[') || normalized.includes(']')) {
    return { path: 'label', code: 'reserved_characters' };
  }
  return null;
}
