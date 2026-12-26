import { STORAGE_KEYS } from '$lib/utils/constants';
import { browserStorage, createDeviceDraftStore, type DeviceDraftStore } from '../deviceDraftStore';
import type { TimelineDoc } from './document';

/** The plan and lyrics versions a timeline is written against. */
export interface TimelineLinks {
  planVersionId: string;
  lyricsVersionId: string | null;
}

/** The version an edit started from; `null` for a timeline that starts a new history. */
export interface TimelineBase {
  id: string;
  versionNumber: number;
}

export interface StoredTimelineDraft {
  savedAt: string;
  base: TimelineBase | null;
  links: TimelineLinks;
  doc: TimelineDoc;
}

/** One record per user and audio version. It holds times and the words Suno heard. */
export type TimelineDraftStore = DeviceDraftStore<StoredTimelineDraft>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isSpan = (value: Record<string, unknown>) =>
  Number.isInteger(value.start_ms) && Number.isInteger(value.end_ms);
const isListOf = (value: unknown, check: (item: Record<string, unknown>) => boolean) =>
  Array.isArray(value) && value.every((item) => isRecord(item) && check(item));

/** Checks the shape only; whether the times still fit the audio is `validateTimeline`'s question. */
function parseDraft(value: unknown): StoredTimelineDraft | null {
  if (!isRecord(value)) return null;
  const { base, links, doc } = value;
  const valid =
    (base === null ||
      (isRecord(base) && typeof base.id === 'string' && Number.isInteger(base.versionNumber))) &&
    isRecord(links) &&
    typeof links.planVersionId === 'string' &&
    (links.lyricsVersionId === null || typeof links.lyricsVersionId === 'string') &&
    isRecord(doc) &&
    isListOf(doc.sections, (span) => typeof span.section_id === 'string' && isSpan(span)) &&
    isListOf(
      doc.lines,
      (line) =>
        typeof line.section_id === 'string' &&
        Number.isInteger(line.line_index) &&
        isSpan(line) &&
        isListOf(
          line.words,
          (word) =>
            typeof word.text === 'string' && typeof word.inferred === 'boolean' && isSpan(word),
        ),
    );
  return valid ? (value as unknown as StoredTimelineDraft) : null;
}

export function createTimelineDraftStore(storage: Storage | undefined): TimelineDraftStore {
  return createDeviceDraftStore(storage, {
    prefix: STORAGE_KEYS.STUDIO_TIMELINE_DRAFT,
    parse: parseDraft,
    // A document can reach 128 KiB, and all drafts share the origin's storage quota.
    maxPerUser: 10,
  });
}

export const timelineDraftStore = createTimelineDraftStore(browserStorage());
