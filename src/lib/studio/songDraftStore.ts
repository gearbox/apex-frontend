import { STORAGE_KEYS } from '$lib/utils/constants';
import { browserStorage, createDeviceDraftStore, type DeviceDraftStore } from './deviceDraftStore';
import type { Pair, SongDraft } from './songDraft';

export interface StoredSongDraft {
  savedAt: string;
  base: Pair;
  draft: SongDraft;
}

/** One record per user and track. */
export type SongDraftStore = DeviceDraftStore<StoredSongDraft>;

function isStoredSunoOptions(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const options = value as Record<string, unknown>;
  const controlsValue = options.controls;
  if (!controlsValue || typeof controlsValue !== 'object' || Array.isArray(controlsValue)) {
    return false;
  }
  const controls = controlsValue as Record<string, unknown>;
  const inRange = (entry: unknown, min: number, max: number) =>
    entry === null ||
    (typeof entry === 'number' && Number.isFinite(entry) && entry >= min && entry <= max);
  return (
    (typeof options.model === 'string' || options.model === null) &&
    (options.vocalGender === null ||
      options.vocalGender === 'male' ||
      options.vocalGender === 'female') &&
    inRange(controls.weirdness, 0, 1) &&
    inRange(controls.styleInfluence, 0, 1) &&
    (controls.variety === null ||
      (typeof controls.variety === 'number' &&
        Number.isInteger(controls.variety) &&
        controls.variety >= 0 &&
        controls.variety <= 4))
  );
}

function parseRecord(stored: unknown): StoredSongDraft | null {
  const value = stored as Partial<StoredSongDraft>;
  const draft = value.draft as SongDraft | undefined;
  const isStringList = (items: unknown): items is string[] =>
    Array.isArray(items) && items.every((item) => typeof item === 'string');
  const sectionsValid =
    Array.isArray(draft?.sections) &&
    draft.sections.every(
      (section) =>
        !!section &&
        typeof section.id === 'string' &&
        typeof section.kind === 'string' &&
        typeof section.label === 'string' &&
        typeof section.instrumental === 'boolean' &&
        typeof section.duration === 'string' &&
        typeof section.notes === 'string' &&
        typeof section.lyrics === 'string' &&
        isStringList(section.delivery) &&
        isStringList(section.styleTags) &&
        isStringList(section.styleAvoid),
    );
  const sunoValid =
    !!draft &&
    (!Object.prototype.hasOwnProperty.call(draft, 'suno') || isStoredSunoOptions(draft.suno));
  if (
    value.base &&
    (value.base.plan === null || typeof value.base.plan === 'string') &&
    (value.base.lyrics === null || typeof value.base.lyrics === 'string') &&
    draft &&
    typeof draft.title === 'string' &&
    typeof draft.idea === 'string' &&
    typeof draft.tempo === 'string' &&
    typeof draft.instrumental === 'boolean' &&
    typeof draft.language === 'string' &&
    (draft.lineSyllables === null ||
      (!!draft.lineSyllables &&
        Number.isInteger(draft.lineSyllables.min) &&
        Number.isInteger(draft.lineSyllables.max))) &&
    isStringList(draft.styleTags) &&
    isStringList(draft.styleAvoid) &&
    isStringList(draft.references) &&
    sectionsValid &&
    sunoValid
  ) {
    return value as StoredSongDraft;
  }
  return null;
}

export function createLocalSongDraftStore(
  storage: Storage | undefined,
  maxPerUser = 20,
): SongDraftStore {
  return createDeviceDraftStore(storage, {
    prefix: STORAGE_KEYS.STUDIO_SONG_DRAFT,
    parse: parseRecord,
    maxPerUser,
  });
}

export const songDraftStore = createLocalSongDraftStore(browserStorage());
