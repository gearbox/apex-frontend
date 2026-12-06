import { STUDIO_LIMITS } from './limits';
import { deriveOneLineTitle } from './text';

export interface MemoryFields {
  title: string;
  body: string;
  occurred_on?: string | null;
  themes: string[];
  imagery: string[];
  salience: number;
}

export type MemoryFormPayload = MemoryFields;

/** Proposes a one-line diary title from the first non-blank body line. */
export function deriveMemoryTitle(body: string): string {
  return deriveOneLineTitle(body, STUDIO_LIMITS.memoryTitle);
}

/** Returns a YYYY-MM-DD date in the user's local time zone. */
export function todayLocalIsoDate(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Formats a date-only string as a local date without UTC date shifting. */
export function formatLocalIsoDate(value: string, locale: string): string {
  const [year, month, day] = value.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(
    new Date(year, month - 1, day),
  );
}
