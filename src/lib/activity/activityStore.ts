type ActivityRunKind = 'plan' | 'lyrics' | 'revise_lyrics';
type ActivityRunStatus = 'succeeded' | 'failed' | 'cancelled';

export interface ActivityRunEntry {
  id: string;
  kind: 'studio_run';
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

export interface ActivitySunoGenerationEntry {
  id: string;
  kind: 'suno_generation';
  at: string;
  read: boolean;
  generationId: string;
  /** Keeps the legacy run activity shape safely readable by older consumers. */
  runId?: undefined;
  status: 'succeeded' | 'failed';
  readySongs: number;
  trackId: string;
  projectId: string;
  trackTitle: string;
}

export interface ActivityMemoryDraftEntry {
  id: string;
  kind: 'memory_draft';
  at: string;
  read: boolean;
  /** Lets legacy activity consumers safely read this discriminant as undefined. */
  runId?: undefined;
  draftId: string;
  chatId: string;
  /** Empty when the chat could not be resolved; such notices render without a link. */
  artistId: string;
  artistName: string;
  status: 'succeeded' | 'failed';
}

export type ActivityEntry =
  ActivityRunEntry | ActivitySunoGenerationEntry | ActivityMemoryDraftEntry;

export type ActivityAddResult = 'saved' | 'session_only' | 'duplicate';

export interface ActivityStore {
  /** True while entries persist across reloads. False once the store has degraded. */
  readonly available: boolean;
  list(userId: string): ActivityEntry[];
  /** Throws on an invalid entry or empty userId (a programming error). */
  add(userId: string, entry: ActivityEntry): ActivityAddResult;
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
  const common =
    typeof entry.id === 'string' &&
    typeof entry.at === 'string' &&
    !Number.isNaN(Date.parse(entry.at)) &&
    typeof entry.read === 'boolean';
  if (!common) return false;
  const validators: Record<ActivityEntry['kind'], (item: Record<string, unknown>) => boolean> = {
    studio_run: (item) =>
      typeof item.runId === 'string' &&
      (item.runKind === 'plan' || item.runKind === 'lyrics' || item.runKind === 'revise_lyrics') &&
      (item.status === 'succeeded' || item.status === 'failed' || item.status === 'cancelled') &&
      typeof item.trackId === 'string' &&
      typeof item.projectId === 'string' &&
      typeof item.trackTitle === 'string',
    suno_generation: (item) =>
      typeof item.generationId === 'string' &&
      (item.status === 'succeeded' || item.status === 'failed') &&
      typeof item.readySongs === 'number' &&
      Number.isInteger(item.readySongs) &&
      item.readySongs >= 0 &&
      typeof item.trackId === 'string' &&
      typeof item.projectId === 'string' &&
      typeof item.trackTitle === 'string',
    memory_draft: (item) =>
      typeof item.draftId === 'string' &&
      typeof item.chatId === 'string' &&
      typeof item.artistId === 'string' &&
      typeof item.artistName === 'string' &&
      (item.status === 'succeeded' || item.status === 'failed'),
  };
  if (
    entry.kind !== 'studio_run' &&
    entry.kind !== 'suno_generation' &&
    entry.kind !== 'memory_draft'
  )
    return false;
  return validators[entry.kind](entry);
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

function newestFirst(entries: ActivityEntry[]): ActivityEntry[] {
  return [...entries]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, ACTIVITY_ENTRY_LIMIT);
}

function assertValid(userId: string, entry: ActivityEntry): void {
  if (!userId || !isActivityEntry(entry)) throw new TypeError('Invalid activity entry');
}

export function createLocalActivityStore(
  storage: Storage | undefined,
  onChange: (userId: string) => void = () => undefined,
): ActivityStore {
  /** What storage last returned per user; seeds the session copy when the store degrades. */
  const lastRead = new Map<string, ActivityEntry[]>();
  let session: ActivityStore | null = null;

  function degrade(): ActivityStore {
    session ??= createMemoryActivityStore(onChange, (userId) => lastRead.get(userId) ?? []);
    return session;
  }
  if (!storage) degrade();

  /** `null` means storage failed and the store has degraded. */
  function readStored(userId: string): ActivityEntry[] | null {
    try {
      const entries = parseEntries(storage!.getItem(keyFor(userId)));
      lastRead.set(userId, entries);
      return entries;
    } catch {
      degrade();
      return null;
    }
  }

  return {
    get available() {
      return session === null;
    },
    list(userId) {
      if (!userId) return [];
      if (session) return session.list(userId);
      return readStored(userId)?.map((entry) => ({ ...entry })) ?? session!.list(userId);
    },
    add(userId, entry) {
      assertValid(userId, entry);
      if (session) return session.add(userId, entry);
      const entries = readStored(userId);
      if (entries === null) return session!.add(userId, entry);
      if (entries.some((item) => item.id === entry.id)) return 'duplicate';
      const next = newestFirst([...entries, { ...entry }]);
      try {
        storage!.setItem(keyFor(userId), JSON.stringify(next));
      } catch {
        return degrade().add(userId, entry);
      }
      lastRead.set(userId, next);
      onChange(userId);
      return 'saved';
    },
    markAllRead(userId) {
      if (!userId) return;
      if (session) return session.markAllRead(userId);
      const entries = readStored(userId);
      if (entries === null) return session!.markAllRead(userId);
      if (!entries.some((entry) => !entry.read)) return;
      const next = entries.map((entry) => ({ ...entry, read: true }));
      try {
        storage!.setItem(keyFor(userId), JSON.stringify(next));
        lastRead.set(userId, next);
        onChange(userId);
      } catch {
        degrade().markAllRead(userId);
      }
    },
    clear(userId) {
      if (!userId) return;
      try {
        storage?.removeItem(keyFor(userId));
      } catch {
        // Nothing more can be done for the stored copy; the session copy is still cleared.
      }
      lastRead.delete(userId);
      if (session) session.clear(userId);
      else onChange(userId);
    },
  };
}

export function createMemoryActivityStore(
  onChange: (userId: string) => void = () => undefined,
  seed: (userId: string) => ActivityEntry[] = () => [],
): ActivityStore {
  const users = new Map<string, ActivityEntry[]>();
  function entriesFor(userId: string): ActivityEntry[] {
    if (!users.has(userId)) {
      users.set(
        userId,
        seed(userId).map((entry) => ({ ...entry })),
      );
    }
    return users.get(userId)!;
  }

  return {
    available: false,
    list(userId) {
      if (!userId) return [];
      return entriesFor(userId).map((entry) => ({ ...entry }));
    },
    add(userId, entry) {
      assertValid(userId, entry);
      const entries = entriesFor(userId);
      if (entries.some((item) => item.id === entry.id)) return 'duplicate';
      users.set(userId, newestFirst([...entries, { ...entry }]));
      onChange(userId);
      return 'session_only';
    },
    markAllRead(userId) {
      if (!userId) return;
      const entries = entriesFor(userId);
      if (!entries.some((entry) => !entry.read)) return;
      users.set(
        userId,
        entries.map((entry) => ({ ...entry, read: true })),
      );
      onChange(userId);
    },
    clear(userId) {
      if (!userId) return;
      users.set(userId, []);
      onChange(userId);
    },
  };
}
