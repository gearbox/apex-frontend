import { describe, expect, it, vi } from 'vitest';
import {
  ACTIVITY_ENTRY_LIMIT,
  ACTIVITY_STORAGE_PREFIX,
  createLocalActivityStore,
  createMemoryActivityStore,
  type ActivityEntry,
} from './activityStore';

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
  it('stores per-user entries newest first, deduplicates, and caps the list at 50', () => {
    const store = createMemoryActivityStore();
    for (let i = 0; i < ACTIVITY_ENTRY_LIMIT + 5; i++) store.add('user-a', entry(i));
    expect(store.list('user-a')).toHaveLength(ACTIVITY_ENTRY_LIMIT);
    expect(store.list('user-a')[0]?.id).toBe('run-54');
    expect(store.add('user-a', entry(54))).toBe(false);
    expect(store.list('user-b')).toEqual([]);
  });

  it('persists, marks read, and clears only the selected user key', () => {
    const storage = window.localStorage;
    storage.clear();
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

  it('ignores malformed stored data and reports unavailable storage failures', () => {
    const storage = window.localStorage;
    storage.clear();
    storage.setItem(`${ACTIVITY_STORAGE_PREFIX}user-a`, '{bad json');
    expect(createLocalActivityStore(storage).list('user-a')).toEqual([]);
    const unavailable = createLocalActivityStore({
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => undefined,
      clear: () => undefined,
      key: () => null,
      get length() {
        return 0;
      },
    });
    expect(unavailable.add('user-a', entry(1))).toBe(false);
    expect(unavailable.available).toBe(false);
  });
});
