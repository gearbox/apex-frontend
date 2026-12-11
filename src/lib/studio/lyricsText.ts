import {
  casefold,
  isPySpace,
  normalizeText,
  pyTrim,
  pyTrimEnd,
  pyTrimStart,
  PY_WHITESPACE,
  PY_WHITESPACE_RUN,
} from './normalize';
import { STUDIO_LIMITS } from './limits';
import type { LyricLine } from './songDraft';
export type LyricRowCode =
  | 'reserved_characters'
  | 'looks_like_header'
  | 'delivery_without_line'
  | 'delivery_twice'
  | 'empty_delivery'
  | 'delivery_too_many'
  | 'delivery_too_long'
  | 'line_too_long'
  | 'too_many_lines';

export interface LyricRowIssue {
  row: number;
  code: LyricRowCode;
  max?: number;
}

export interface ParsedSectionLyrics {
  lines: LyricLine[];
  rows: number[];
  issues: LyricRowIssue[];
}

/** Kept in sync with apex/src/studio/section_names.py ALIASES. */
export const SECTION_HEADER_ALIASES = [
  'intro',
  'verse',
  'pre chorus',
  'prechorus',
  'chorus',
  'refrain',
  'post chorus',
  'postchorus',
  'hook',
  'bridge',
  'build',
  'build up',
  'buildup',
  'drop',
  'breakdown',
  'break',
  'instrumental',
  'solo',
  'interlude',
  'outro',
  'end',
  'fade out',
] as const;

const HEADER_ALIAS_SET = new Set<string>(SECTION_HEADER_ALIASES);
const NAME_MODIFIERS = new Set(['final', 'last']);

/** `name` without an optional trailing `<whitespace><1-2 digits>`. Reads from the end, so there is
 *  nothing to backtrack over: it runs on every keystroke, and a row can be very long. */
function baseName(name: string): string {
  const text = pyTrim(name);
  let start = text.length;
  while (start > 0 && text.length - start < 2 && /\p{Nd}/u.test(text[start - 1]!)) start -= 1;
  if (start < text.length && start > 0 && isPySpace(text[start - 1]!))
    return pyTrimEnd(text.slice(0, start));
  return text;
}

/** Index of the earliest name/descriptor separator, or -1. Mirrors section_names.split_header. */
function headerSeparatorIndex(content: string): number {
  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];
    if (character === ':' || character === '|') return index;
    if (
      (character === '-' || character === '–' || character === '—') &&
      index > 0 &&
      index + 1 < content.length &&
      isPySpace(content[index - 1] ?? '') &&
      isPySpace(content[index + 1] ?? '')
    ) {
      return index;
    }
  }
  return -1;
}

/** Mirror section_names.resolve_kind(split_header(content)) (S2d), including its strip(). */
export function looksLikeSectionHeader(bracketContent: string): boolean {
  const separatorIndex = headerSeparatorIndex(bracketContent);
  let name = pyTrim(
    separatorIndex === -1 ? bracketContent : bracketContent.slice(0, separatorIndex),
  );
  const modifierEnd = name.search(PY_WHITESPACE);
  if (modifierEnd !== -1 && NAME_MODIFIERS.has(casefold(name.slice(0, modifierEnd)))) {
    name = pyTrimStart(name.slice(modifierEnd));
  }
  const key = casefold(baseName(name))
    .replace(/-/gu, ' ')
    .split(PY_WHITESPACE_RUN)
    .filter(Boolean)
    .join(' ');
  return HEADER_ALIAS_SET.has(key);
}

/** Mirror validation.py's reserved_delivery_tag check on the normalized, comma-joined delivery. */
function deliveryReadsAsHeader(delivery: readonly string[]): boolean {
  return looksLikeSectionHeader(delivery.join(', '));
}

export function parseSectionLyrics(text: string): ParsedSectionLyrics {
  const lines: LyricLine[] = [];
  const rows: number[] = [];
  const issues: LyricRowIssue[] = [];
  let pendingDelivery: string[] | null = null;
  let pendingDeliveryRow = -1;

  const addIssue = (row: number, code: LyricRowCode, max?: number) => {
    issues.push({ row, code, ...(max === undefined ? {} : { max }) });
  };

  text.split(/\r?\n/u).forEach((rawRow, row) => {
    const value = rawRow.trim();
    if (!value) return;

    const deliveryMatch = /^\[(.*)\]$/u.exec(value);
    if (deliveryMatch) {
      const inside = deliveryMatch[1] ?? '';
      const items = inside.split(',').map(normalizeText);
      const delivery = items.filter(Boolean);
      if (delivery.length > 0 && deliveryReadsAsHeader(delivery)) {
        addIssue(row, 'looks_like_header');
        return;
      }
      if (pendingDelivery !== null) addIssue(row, 'delivery_twice');
      if (items.some((item) => !item)) addIssue(row, 'empty_delivery');
      if (delivery.length > STUDIO_LIMITS.lineDelivery.items) {
        addIssue(row, 'delivery_too_many', STUDIO_LIMITS.lineDelivery.items);
      }
      for (const item of delivery) {
        if (Array.from(item).length > STUDIO_LIMITS.lineDelivery.length) {
          addIssue(row, 'delivery_too_long', STUDIO_LIMITS.lineDelivery.length);
        }
      }
      pendingDelivery = delivery;
      pendingDeliveryRow = row;
      return;
    }

    const normalized = normalizeText(value);
    if (normalized.includes('[') || normalized.includes(']')) addIssue(row, 'reserved_characters');
    if (Array.from(normalized).length > 300) addIssue(row, 'line_too_long', 300);
    lines.push({ text: normalized, delivery: pendingDelivery ?? [] });
    rows.push(row);
    pendingDelivery = null;
    pendingDeliveryRow = -1;
    if (lines.length === 65) addIssue(row, 'too_many_lines', 64);
  });

  if (pendingDelivery !== null) addIssue(pendingDeliveryRow, 'delivery_without_line');
  return { lines, rows, issues };
}

export function serializeSectionLyrics(lines: readonly LyricLine[]): string {
  return lines
    .flatMap((line) => [
      ...(line.delivery?.length ? [`[${line.delivery.join(', ')}]`] : []),
      line.text,
    ])
    .join('\n');
}
