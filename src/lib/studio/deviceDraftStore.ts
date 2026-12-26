import { browser } from '$app/environment';

/** Unsaved work kept on this device, one record per user and entity. Sign-out clears the user's. */
export interface DeviceDraftStore<T extends { savedAt: string }> {
  /** False once storage has refused a read or a write; nothing is kept from then on. */
  readonly available: boolean;
  load(userId: string, id: string): T | null;
  save(userId: string, id: string, record: T): boolean;
  remove(userId: string, id: string): void;
  list(userId: string): Array<{ id: string; savedAt: string }>;
  clearUser(userId: string): void;
}

interface DeviceDraftOptions<T> {
  /** The storage key prefix, with its format version. Changing the record's shape means a new one. */
  prefix: string;
  /** Check a stored value. `null` drops the record. */
  parse: (value: unknown) => T | null;
  /** Saving one more removes the user's oldest record. */
  maxPerUser: number;
}

export function createDeviceDraftStore<T extends { savedAt: string }>(
  storage: Storage | undefined,
  { prefix, parse, maxPerUser }: DeviceDraftOptions<T>,
): DeviceDraftStore<T> {
  let usable = storage !== undefined;
  const userPrefix = (userId: string) => `${prefix}:${userId}:`;

  function read(raw: string | null): T | null {
    if (!raw) return null;
    try {
      const value = JSON.parse(raw) as { savedAt?: unknown } | null;
      if (typeof value?.savedAt !== 'string' || Number.isNaN(Date.parse(value.savedAt)))
        return null;
      return parse(value);
    } catch {
      return null;
    }
  }

  function userKeys(userId: string): string[] {
    const keys = Array.from({ length: storage!.length }, (_, index) => storage!.key(index));
    return keys.filter((key): key is string => key?.startsWith(userPrefix(userId)) ?? false);
  }

  /** The user's readable records, oldest first. Unreadable ones are removed on the way. */
  function records(userId: string): Array<{ key: string; savedAt: string }> {
    return userKeys(userId)
      .flatMap((key) => {
        const record = read(storage!.getItem(key));
        if (record) return [{ key, savedAt: record.savedAt }];
        storage!.removeItem(key);
        return [];
      })
      .sort((a, b) => Date.parse(a.savedAt) - Date.parse(b.savedAt));
  }

  /** Run a storage operation; a refusal marks the store unavailable. */
  function attempt<R>(operation: () => R, fallback: R): R {
    if (!storage) return fallback;
    try {
      return operation();
    } catch {
      usable = false;
      return fallback;
    }
  }

  return {
    get available() {
      return usable;
    },
    // An empty user id would file the draft under a key that sign-out never clears.
    load(userId, id) {
      if (!usable || !userId) return null;
      return attempt(() => {
        const key = userPrefix(userId) + id;
        const raw = storage!.getItem(key);
        const record = read(raw);
        if (raw && !record) storage!.removeItem(key);
        return record;
      }, null);
    },
    save(userId, id, record) {
      if (!usable || !userId) return false;
      return attempt(() => {
        const key = userPrefix(userId) + id;
        storage!.setItem(key, JSON.stringify(record));
        const others = records(userId).filter((item) => item.key !== key);
        const excess = Math.max(0, others.length + 1 - Math.max(1, maxPerUser));
        for (const oldest of others.slice(0, excess)) storage!.removeItem(oldest.key);
        return true;
      }, false);
    },
    remove(userId, id) {
      attempt(() => storage!.removeItem(userPrefix(userId) + id), undefined);
    },
    list(userId) {
      if (!usable) return [];
      return attempt(
        () =>
          records(userId).map(({ key, savedAt }) => ({
            id: key.slice(userPrefix(userId).length),
            savedAt,
          })),
        [],
      );
    },
    clearUser(userId) {
      attempt(() => userKeys(userId).forEach((key) => storage!.removeItem(key)), undefined);
    },
  };
}

export function browserStorage(): Storage | undefined {
  if (!browser) return undefined;
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}
