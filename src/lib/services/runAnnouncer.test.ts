import { describe, expect, it, vi } from 'vitest';
import { createMemoryActivityStore } from '$lib/activity/activityStore';
import { announceTerminalRun } from './runAnnouncer';

const run = {
  id: 'run-1',
  track_id: 'track-1',
  kind: 'plan' as const,
  status: 'succeeded' as const,
};

function dependencies(visibleTrack: string | null, wasCancelledHere?: (id: string) => boolean) {
  return {
    activity: createMemoryActivityStore(),
    toast: vi.fn(),
    userId: 'user-1',
    visibleTrack: () => visibleTrack,
    resolveTrack: vi.fn().mockResolvedValue({ projectId: 'project-1', trackTitle: 'Song' }),
    wasCancelledHere,
  };
}

describe('run terminal announcements', () => {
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
});
