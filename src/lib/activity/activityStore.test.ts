import { describe, expect, it, vi } from 'vitest';
import {
  ACTIVITY_ENTRY_LIMIT,
  ACTIVITY_STORAGE_PREFIX,
  createLocalActivityStore,
  createMemoryActivityStore,
  type ActivityEntry,
} from './activityStore';
import { FakeStorage } from './activityStore.test-helpers';

function entry(
  index: number,
  at = new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
): ActivityEntry {
  return {
    id: `run-${index}`,
    kind: 'studio_run',
    at,
    read: false,
    runId: `run-${index}`,
    runKind: 'plan',
    status: 'succeeded',
    trackId: 'track-1',
    projectId: 'project-1',
    trackTitle: 'Song',
  };
}

describe('ActivityStore', () => {
  it('keeps run and Suno shapes and restores memory draft entries with per-kind validation', () => {
    const storage = new FakeStorage();
    const stored = [
      entry(1),
      {
        id: 'memory_draft:draft-1',
        kind: 'memory_draft',
        at: new Date(Date.UTC(2026, 0, 4)).toISOString(),
        read: false,
        draftId: 'draft-1',
        chatId: 'chat-1',
        artistId: 'artist-1',
        artistName: 'Artist',
        status: 'succeeded',
      },
      {
        id: 'suno_generation:gen-1',
        kind: 'suno_generation',
        at: new Date(Date.UTC(2026, 0, 2)).toISOString(),
        read: false,
        generationId: 'gen-1',
        status: 'succeeded',
        readySongs: 2,
        trackId: 'track-1',
        projectId: 'project-1',
        trackTitle: 'Song',
      },
      {
        id: 'suno_generation:bad',
        kind: 'suno_generation',
        at: new Date(Date.UTC(2026, 0, 3)).toISOString(),
        read: false,
        generationId: 'bad',
        status: 'unknown',
        readySongs: -1,
        trackId: 'track-1',
        projectId: 'project-1',
        trackTitle: 'Song',
      },
      {
        id: 'future:unknown',
        kind: 'future_kind',
        at: new Date(Date.UTC(2026, 0, 5)).toISOString(),
        read: false,
      },
    ];
    storage.setItem(`${ACTIVITY_STORAGE_PREFIX}user-a`, JSON.stringify(stored));
    const store = createLocalActivityStore(storage);
    expect(store.list('user-a').map(({ id }) => id)).toEqual([
      'memory_draft:draft-1',
      'suno_generation:gen-1',
      'run-1',
    ]);
  });

  it('add reports saved for a new entry and duplicate for the same id', () => {
    const store = createLocalActivityStore(new FakeStorage());
    expect(store.add('user-a', entry(1))).toBe('saved');
    expect(store.add('user-a', entry(1))).toBe('duplicate');
    expect(store.available).toBe(true);
  });

  it('a quota error on add keeps the entry for this session, reports session_only and marks the store unavailable', () => {
    const storage = new FakeStorage();
    storage.failSetItem = true;
    const changed = vi.fn();
    const store = createLocalActivityStore(storage, changed);

    expect(store.add('user-a', entry(1))).toBe('session_only');
    expect(store.available).toBe(false);
    expect(store.list('user-a')).toEqual([entry(1)]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('after a failed write the stored history stays listed with the new entry, newest first', () => {
    const storage = new FakeStorage();
    const store = createLocalActivityStore(storage);
    store.add('user-a', entry(1));
    storage.failSetItem = true;

    expect(store.add('user-a', entry(2))).toBe('session_only');
    expect(store.list('user-a').map((item) => item.id)).toEqual(['run-2', 'run-1']);
    expect(store.available).toBe(false);
  });

  it('a replay after degrading is a duplicate', () => {
    const storage = new FakeStorage();
    const store = createLocalActivityStore(storage);
    store.add('user-a', entry(1));
    storage.failSetItem = true;
    expect(store.add('user-a', entry(2))).toBe('session_only');

    expect(store.add('user-a', entry(2))).toBe('duplicate');
  });

  it('markAllRead clears the unread count while degraded and notifies once', () => {
    const storage = new FakeStorage();
    const changed = vi.fn();
    const store = createLocalActivityStore(storage, changed);
    store.add('user-a', entry(1));
    changed.mockClear();
    storage.failSetItem = true;

    store.markAllRead('user-a');

    expect(store.list('user-a')).toMatchObject([{ id: 'run-1', read: true }]);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenCalledWith('user-a');
  });

  it('with no storage, add reports session_only, dedupes, and lists the entries', () => {
    const store = createLocalActivityStore(undefined);

    expect(store.available).toBe(false);
    expect(store.add('user-a', entry(1))).toBe('session_only');
    expect(store.add('user-a', entry(1))).toBe('duplicate');
    expect(store.list('user-a')).toEqual([entry(1)]);
  });

  it('a getItem SecurityError degrades instead of hiding entries', () => {
    const storage = new FakeStorage();
    const store = createLocalActivityStore(storage);
    store.add('user-a', entry(1));
    storage.failGetItem = true;

    expect(store.list('user-a')).toEqual([entry(1)]);
    expect(store.available).toBe(false);
  });

  it('clear removes the persisted key and the session copy after a failed write', () => {
    const storage = new FakeStorage();
    const changed = vi.fn();
    const store = createLocalActivityStore(storage, changed);
    store.add('user-a', entry(1));
    storage.failSetItem = true;
    store.add('user-a', entry(2));
    changed.mockClear();

    store.clear('user-a');

    expect(storage.getItem(`${ACTIVITY_STORAGE_PREFIX}user-a`)).toBeNull();
    expect(store.list('user-a')).toEqual([]);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('clear is per user while degraded and does not re-seed cleared entries', () => {
    const storage = new FakeStorage();
    const store = createLocalActivityStore(storage);
    store.add('user-a', entry(1));
    store.add('user-b', entry(2));
    storage.failSetItem = true;
    store.add('user-a', entry(3));

    store.clear('user-a');

    expect(store.list('user-a')).toEqual([]);
    expect(store.list('user-b')).toEqual([entry(2)]);
  });

  it('add throws on an invalid entry or an empty user id', () => {
    const store = createLocalActivityStore(new FakeStorage());

    expect(() => store.add('user-a', {} as ActivityEntry)).toThrow(TypeError);
    expect(() => store.add('', entry(1))).toThrow(TypeError);
  });

  it('the memory store seeds a user once from seed()', () => {
    const seed = vi.fn(() => [entry(1)]);
    const store = createMemoryActivityStore(() => undefined, seed);

    expect(store.available).toBe(false);
    expect(store.list('user-a')).toEqual([entry(1)]);
    expect(store.add('user-a', entry(2))).toBe('session_only');
    expect(store.list('user-a').map((item) => item.id)).toEqual(['run-2', 'run-1']);
    expect(seed).toHaveBeenCalledTimes(1);
    expect(seed).toHaveBeenCalledWith('user-a');
  });

  it('stores per-user entries newest first and caps the list at 50', () => {
    const store = createMemoryActivityStore();
    for (let i = 0; i < ACTIVITY_ENTRY_LIMIT + 5; i++) store.add('user-a', entry(i));

    expect(store.list('user-a')).toHaveLength(ACTIVITY_ENTRY_LIMIT);
    expect(store.list('user-a')[0]?.id).toBe('run-54');
    expect(store.add('user-a', entry(54))).toBe('duplicate');
    expect(store.list('user-b')).toEqual([]);
  });

  it('persists, marks read, and clears only the selected user key', () => {
    const storage = new FakeStorage();
    const changed = vi.fn();
    const store = createLocalActivityStore(storage, changed);
    store.add('user-a', entry(1));
    store.add('user-b', entry(2));
    expect(storage.getItem(`${ACTIVITY_STORAGE_PREFIX}user-a`)).toContain('run-1');
    expect(store.list('user-a')[0]?.read).toBe(false);
    store.markAllRead('user-a');
    expect(store.list('user-a')[0]?.read).toBe(true);
    store.clear('user-a');
    expect(store.list('user-a')).toEqual([]);
    expect(store.list('user-b')).toHaveLength(1);
    expect(changed).toHaveBeenCalledWith('user-a');
  });

  it('ignores malformed stored data', () => {
    const storage = new FakeStorage();
    storage.setItem(`${ACTIVITY_STORAGE_PREFIX}user-a`, '{bad json');
    expect(createLocalActivityStore(storage).list('user-a')).toEqual([]);
  });
});
