/** Counts normalized Unicode code points, matching the API's text limits. */
export function codePointLength(value: string): number {
  return Array.from(value.normalize('NFC')).length;
}

/** Proposes a one-line title from the first non-blank line of a text block. */
export function deriveOneLineTitle(text: string, max: number): string {
  const firstLine = text
    .normalize('NFC')
    .split(/\r?\n/u)
    .find((line) => line.trim().length > 0);
  if (!firstLine) return '';

  const collapsed = firstLine.trim().replace(/\s+/gu, ' ');
  const points = Array.from(collapsed);
  if (points.length <= max) return collapsed;

  const prefix = points.slice(0, max);
  const cutAt = prefix.lastIndexOf(' ');
  return (cutAt >= max / 2 ? prefix.slice(0, cutAt) : prefix).join('').trimEnd();
}
