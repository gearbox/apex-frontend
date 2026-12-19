import { casefold, normalizeText } from '$lib/studio/normalize';
import { STUDIO_LIMITS } from '$lib/studio/limits';

export const REFERENCE_LABEL_SUGGESTIONS = [
  'Face',
  'Full body',
  'Profile',
  'Outfit',
  'Hair',
  'Hands',
  'Texture',
] as const;

function usedLabels(labels: readonly string[]): Set<string> {
  return new Set(labels.map((label) => casefold(normalizeText(label))));
}

export function availableReferenceLabels(
  labels: readonly string[],
): (typeof REFERENCE_LABEL_SUGGESTIONS)[number][] {
  const used = usedLabels(labels);
  return REFERENCE_LABEL_SUGGESTIONS.filter((label) => !used.has(casefold(label)));
}

export function defaultReferenceLabel(labels: readonly string[]): string {
  const [suggestion] = availableReferenceLabels(labels);
  if (suggestion) return suggestion;
  const used = usedLabels(labels);
  for (let index = 1; index <= STUDIO_LIMITS.castReferences + labels.length + 1; index += 1) {
    const label = `Reference ${index}`;
    if (!used.has(casefold(label))) return label;
  }
  return `Reference ${labels.length + 1}`;
}
