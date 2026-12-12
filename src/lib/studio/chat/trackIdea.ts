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
