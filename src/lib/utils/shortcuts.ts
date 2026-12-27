/** The Latin letter of an unshifted Ctrl/⌘ shortcut, or null. Follows the layout when it types Latin
 *  letters (Z and Y swap on QWERTZ) and the physical key when it doesn't (Cyrillic). */
export function shortcutLetter(event: KeyboardEvent): string | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return null;
  const key = event.key.toLowerCase();
  if (/^[a-z]$/.test(key)) return key;
  return /^Key([A-Z])$/.exec(event.code)?.[1]?.toLowerCase() ?? null;
}
