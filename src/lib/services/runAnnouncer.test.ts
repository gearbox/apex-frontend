import { describe, expect, it, vi } from 'vitest';
import {
  createLocalActivityStore,
  createMemoryActivityStore,
  type ActivityStore,
} from '$lib/activity/activityStore';
import { FakeStorage } from '$lib/activity/activityStore.test-helpers';
import { announceTerminalRun } from './runAnnouncer';

const run = {
  id: 'run-1',
  track_id: 'track-1',
  kind: 'plan' as const,
  status: 'succeeded' as const,
};

function dependencies(
  visibleTrack: string | null,
  wasCancelledHere?: (id: string) => boolean,
  activity: ActivityStore = createMemoryActivityStore(),
) {
  return {
    activity,
    toast: vi.fn(),
    userId: 'user-1',
    visibleTrack: () => visibleTrack,
    resolveTrack: vi.fn().mockResolvedValue({ projectId: 'project-1', trackTitle: 'Song' }),
    isSessionCurrent: () => true,
    wasCancelledHere,
  };
}

describe('run terminal announcements', () => {
  it('skips Activity when the session changed during track resolution', async () => {
    let signedIn = true;
    let finishLookup!: (value: { projectId: string; trackTitle: string }) => void;
    const wasCancelledHere = vi.fn(() => false);
    const deps = {
      ...dependencies(null, wasCancelledHere),
      resolveTrack: () =>
        new Promise<{ projectId: string; trackTitle: string }>((resolve) => {
          finishLookup = resolve;
        }),
      isSessionCurrent: () => signedIn,
    };

    const announced = announceTerminalRun(run, deps);
    signedIn = false;
    finishLookup({ projectId: 'project-1', trackTitle: 'Song' });
    await announced;

    expect(deps.activity.list('user-1')).toEqual([]);
    expect(deps.toast).not.toHaveBeenCalled();
    expect(wasCancelledHere).not.toHaveBeenCalled();
  });

  it('stamps finished_at', async () => {
    const deps = dependencies(null);

    await announceTerminalRun({ ...run, finished_at: '2026-11-20T10:00:00Z' }, deps);
    await announceTerminalRun({ ...run, id: 'run-2', finished_at: null }, deps);

    const entries = deps.activity.list('user-1').filter((entry) => entry.kind === 'studio_run');
    expect(entries.find((entry) => entry.runId === 'run-1')?.at).toBe('2026-11-20T10:00:00Z');
    expect(
      Date.now() - Date.parse(entries.find((entry) => entry.runId === 'run-2')!.at),
    ).toBeLessThan(5_000);
  });

  it('records visible completions as read without a toast and deduplicates repeated events', async () => {
    const deps = dependencies('track-1');
    await announceTerminalRun(run, deps);
    await announceTerminalRun(run, deps);
    expect(deps.activity.list('user-1')).toMatchObject([{ runId: 'run-1', read: true }]);
    expect(deps.toast).not.toHaveBeenCalled();
  });

  it('links background completions to their result and suppresses a cancellation from this tab', async () => {
    const deps = dependencies(null);
    await announceTerminalRun(run, deps);
    expect(deps.activity.list('user-1')).toMatchObject([{ runId: 'run-1', read: false }]);
    expect(deps.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        action: {
          label: expect.any(String),
          href: '/app/studio/project-1/tracks/track-1?run=run-1',
        },
      }),
    );

    const cancelDeps = dependencies(null, () => true);
    await announceTerminalRun({ ...run, id: 'run-2', status: 'cancelled' }, cancelDeps);
    expect(cancelDeps.activity.list('user-1')).toMatchObject([{ runId: 'run-2', read: true }]);
    expect(cancelDeps.toast).not.toHaveBeenCalled();
  });

  it('a failed run is toasted when Activity cannot be saved', async () => {
    const storage = new FakeStorage();
    storage.failSetItem = true;
    const activity = createLocalActivityStore(storage);
    const deps = dependencies(null, undefined, activity);

    await announceTerminalRun({ ...run, status: 'failed' }, deps);

    expect(activity.available).toBe(false);
    expect(activity.list('user-1')).toMatchObject([{ runId: 'run-1', status: 'failed' }]);
    expect(deps.toast).toHaveBeenCalledTimes(1);
  });

  it('with storage blocked, a replayed run is toasted once', async () => {
    const activity = createLocalActivityStore(undefined);
    const deps = dependencies(null, undefined, activity);

    await announceTerminalRun(run, deps);
    await announceTerminalRun(run, deps);

    expect(activity.list('user-1')).toMatchObject([{ runId: 'run-1' }]);
    expect(deps.toast).toHaveBeenCalledTimes(1);
  });

  it('a run already recorded (by another tab) is not toasted', async () => {
    const storage = new FakeStorage();
    const firstTab = dependencies(null, undefined, createLocalActivityStore(storage));
    await announceTerminalRun(run, firstTab);
    const secondTab = dependencies(null, undefined, createLocalActivityStore(storage));

    await announceTerminalRun(run, secondTab);

    expect(secondTab.toast).not.toHaveBeenCalled();
  });

  it('a visible track or a cancel from this tab still suppresses the toast when the entry is session_only', async () => {
    const visibleDeps = dependencies('track-1', undefined, createLocalActivityStore(undefined));
    await announceTerminalRun(run, visibleDeps);
    expect(visibleDeps.activity.list('user-1')).toMatchObject([{ runId: 'run-1', read: true }]);
    expect(visibleDeps.toast).not.toHaveBeenCalled();

    const cancelDeps = dependencies(null, () => true, createLocalActivityStore(undefined));
    await announceTerminalRun({ ...run, id: 'run-2', status: 'cancelled' }, cancelDeps);
    expect(cancelDeps.activity.list('user-1')).toMatchObject([{ runId: 'run-2', read: true }]);
    expect(cancelDeps.toast).not.toHaveBeenCalled();
  });
});
