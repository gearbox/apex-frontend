export type ActivityKind = 'studio_run';
export type ActivityRunKind = 'plan' | 'lyrics' | 'revise_lyrics';
export type ActivityRunStatus = 'succeeded' | 'failed' | 'cancelled';

export interface ActivityEntry {
  id: string;
  kind: ActivityKind;
  at: string;
  read: boolean;
  runId: string;
  runKind: ActivityRunKind;
  status: ActivityRunStatus;
  trackId: string;
  /** Empty when the track could not be resolved; such notices render without a link. */
  projectId: string;
  trackTitle: string;
}

export interface ActivityStore {
  readonly available: boolean;
  list(userId: string): ActivityEntry[];
  add(userId: string, entry: ActivityEntry): boolean;
  markAllRead(userId: string): void;
  clear(userId: string): void;
}

export const ACTIVITY_STORAGE_PREFIX = 'apex:activity:v1:';
export const ACTIVITY_ENTRY_LIMIT = 50;

const changeListeners = new Set<(userId: string) => void>();

function notifyChange(userId: string): void {
  for (const listener of changeListeners) listener(userId);
}

function localStorageIfAvailable(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export const activityStore = createLocalActivityStore(localStorageIfAvailable(), notifyChange);

export function subscribeActivityChanges(listener: (userId: string) => void): () => void {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

function keyFor(userId: string): string {
  return `${ACTIVITY_STORAGE_PREFIX}${userId}`;
}

function isActivityEntry(value: unknown): value is ActivityEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === 'string' &&
    entry.kind === 'studio_run' &&
    typeof entry.at === 'string' &&
    !Number.isNaN(Date.parse(entry.at)) &&
    typeof entry.read === 'boolean' &&
    typeof entry.runId === 'string' &&
    (entry.runKind === 'plan' || entry.runKind === 'lyrics' || entry.runKind === 'revise_lyrics') &&
    (entry.status === 'succeeded' || entry.status === 'failed' || entry.status === 'cancelled') &&
    typeof entry.trackId === 'string' &&
    typeof entry.projectId === 'string' &&
    typeof entry.trackTitle === 'string'
  );
}

function parseEntries(raw: string | null): ActivityEntry[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isActivityEntry)
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
      .slice(0, ACTIVITY_ENTRY_LIMIT);
  } catch {
    return [];
  }
}

export function createLocalActivityStore(
  storage: Storage | undefined,
  onChange: (userId: string) => void = () => undefined,
): ActivityStore {
  let usable = storage !== undefined;

  function read(userId: string): ActivityEntry[] {
    if (!usable || !storage || !userId) return [];
    try {
      const entries = parseEntries(storage.getItem(keyFor(userId)));
      return entries;
    } catch {
      usable = false;
      return [];
    }
  }

  function write(userId: string, entries: ActivityEntry[]): boolean {
    if (!usable || !storage || !userId) return false;
    try {
      storage.setItem(keyFor(userId), JSON.stringify(entries));
      onChange(userId);
      return true;
    } catch {
      usable = false;
      return false;
    }
  }

  return {
    get available() {
      return usable;
    },
    list(userId) {
      return read(userId).map((entry) => ({ ...entry }));
    },
    add(userId, entry) {
      if (!userId || !isActivityEntry(entry)) return false;
      const entries = read(userId);
      if (entries.some((item) => item.id === entry.id)) return false;
      const next = [...entries, { ...entry }]
        .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
        .slice(0, ACTIVITY_ENTRY_LIMIT);
      return write(userId, next);
    },
    markAllRead(userId) {
      const entries = read(userId);
      if (!entries.some((entry) => !entry.read)) return;
      write(
        userId,
        entries.map((entry) => ({ ...entry, read: true })),
      );
    },
    clear(userId) {
      if (!usable || !storage || !userId) return;
      try {
        storage.removeItem(keyFor(userId));
        onChange(userId);
      } catch {
        usable = false;
      }
    },
  };
}

export function createMemoryActivityStore(
  onChange: (userId: string) => void = () => undefined,
): ActivityStore {
  const users = new Map<string, ActivityEntry[]>();
  return {
    available: true,
    list(userId) {
      return (users.get(userId) ?? []).map((entry) => ({ ...entry }));
    },
    add(userId, entry) {
      if (!userId || !isActivityEntry(entry)) return false;
      const entries = users.get(userId) ?? [];
      if (entries.some((item) => item.id === entry.id)) return false;
      users.set(
        userId,
        [...entries, { ...entry }]
          .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
          .slice(0, ACTIVITY_ENTRY_LIMIT),
      );
      onChange(userId);
      return true;
    },
    markAllRead(userId) {
      const entries = users.get(userId) ?? [];
      users.set(
        userId,
        entries.map((entry) => ({ ...entry, read: true })),
      );
      onChange(userId);
    },
    clear(userId) {
      users.delete(userId);
      onChange(userId);
    },
  };
}
