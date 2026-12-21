import { casefold, normalizeText } from '$lib/studio/normalize';
import { STUDIO_LIMITS } from '$lib/studio/limits';

export interface ReferenceLabelCatalog {
  /** Suggested labels, already localized, in display order. */
  readonly suggestions: readonly string[];
  /** Localized fallback, e.g. "Reference 3". */
  readonly numbered: (index: number) => string;
}

function usedLabels(labels: readonly string[]): Set<string> {
  return new Set(labels.map((label) => casefold(normalizeText(label))));
}

export function availableReferenceLabels(
  labels: readonly string[],
  catalog: ReferenceLabelCatalog,
): string[] {
  const used = usedLabels(labels);
  return catalog.suggestions.filter((label) => !used.has(casefold(normalizeText(label))));
}

export function defaultReferenceLabel(
  labels: readonly string[],
  catalog: ReferenceLabelCatalog,
): string {
  const [suggestion] = availableReferenceLabels(labels, catalog);
  if (suggestion) return suggestion;
  const used = usedLabels(labels);
  for (let index = 1; index <= STUDIO_LIMITS.castReferences + labels.length + 1; index += 1) {
    const label = catalog.numbered(index);
    if (!used.has(casefold(normalizeText(label)))) return label;
  }
  return catalog.numbered(labels.length + 1);
}
