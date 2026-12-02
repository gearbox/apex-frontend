import { describe, expect, it, vi } from 'vitest';
import { createMemoryActivityStore } from '$lib/activity/activityStore';
import { makeSunoGeneration } from '../../mocks/factories/studio';
import { announceTerminalSunoGeneration } from './sunoGenerationAnnouncer';

function deps(visibleTrack: string | null) {
  return {
    activity: createMemoryActivityStore(),
    toast: vi.fn(),
    userId: 'user-1',
    visibleTrack: () => visibleTrack,
    resolveTrack: vi.fn().mockResolvedValue({ projectId: 'project-1', trackTitle: 'Song' }),
    isSessionCurrent: () => true,
  };
}

describe('Suno generation announcements', () => {
  it('adds one Activity entry and no toast for the visible track', async () => {
    const generation = makeSunoGeneration({ id: 'gen-visible', track_id: 'track-1' });
    const handlers = deps('track-1');
    await announceTerminalSunoGeneration(generation, handlers);
    await announceTerminalSunoGeneration(generation, handlers);
    expect(handlers.activity.list('user-1')).toMatchObject([
      { generationId: 'gen-visible', kind: 'suno_generation', read: true },
    ]);
    expect(handlers.toast).not.toHaveBeenCalled();
  });

  it('announces a background completion once with a link to the track', async () => {
    const generation = makeSunoGeneration({ id: 'gen-background', track_id: 'track-2' });
    const handlers = deps(null);
    await announceTerminalSunoGeneration(generation, handlers);
    await announceTerminalSunoGeneration(generation, handlers);
    expect(handlers.activity.list('user-1')).toMatchObject([
      { generationId: 'gen-background', kind: 'suno_generation', read: false },
    ]);
    expect(handlers.toast).toHaveBeenCalledTimes(1);
    expect(handlers.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        action: {
          label: expect.any(String),
          href: expect.stringContaining('?suno_generation=gen-background'),
        },
      }),
    );
  });
});
