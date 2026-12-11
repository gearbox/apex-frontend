/** Python's str.isspace() set used by the backend's split()/strip()/isspace(). Not JS \s:
 *  it includes U+001C–U+001F and U+0085, but excludes U+FEFF. */
const PY_SPACE_CLASS =
  '\\t\\n\\v\\f\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
export const PY_WHITESPACE = new RegExp(`[${PY_SPACE_CLASS}]`, 'u');
export const PY_WHITESPACE_RUN = new RegExp(`[${PY_SPACE_CLASS}]+`, 'u');

/** Python str.strip() equivalent for the backend's whitespace set. */
export function pyTrim(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && isPySpace(value[start]!)) start += 1;
  while (end > start && isPySpace(value[end - 1]!)) end -= 1;
  return value.slice(start, end);
}

/** Python str.lstrip() equivalent for the backend's whitespace set. */
export function pyTrimStart(value: string): string {
  let start = 0;
  while (start < value.length && isPySpace(value[start]!)) start += 1;
  return value.slice(start);
}

/** Python str.rstrip() equivalent for the backend's whitespace set. */
export function pyTrimEnd(value: string): string {
  let end = value.length;
  while (end > 0 && isPySpace(value[end - 1]!)) end -= 1;
  return value.slice(0, end);
}

/** Whether a single character belongs to Python's str.isspace() set. */
export function isPySpace(char: string): boolean {
  return PY_WHITESPACE.test(char);
}

/** NFC, trim, collapse backend whitespace (including line breaks) to one space. */
export function normalizeText(value: string): string {
  return value.normalize('NFC').split(PY_WHITESPACE_RUN).filter(Boolean).join(' ');
}

/** NFC, normalize line endings and trim; blank blocks become null. */
export function normalizeBlock(value: string | null | undefined): string | null {
  if (value == null) return null;
  const normalized = value.normalize('NFC').replace(/\r\n?/gu, '\n').trim();
  return normalized || null;
}

/** Python's str.casefold for the common special cases used in user supplied tags. */
export function casefold(value: string): string {
  return value.normalize('NFC').toLowerCase().replace(/ß/gu, 'ss').replace(/ς/gu, 'σ');
}
