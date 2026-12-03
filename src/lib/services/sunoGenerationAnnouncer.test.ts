import { describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import type { SunoGenerationUpdatedPayload } from '$lib/api/events';
import { createMemoryActivityStore } from '$lib/activity/activityStore';
import { makeSunoGeneration } from '../../mocks/factories/studio';
import { studioKeys } from '$lib/queries/studio';
import {
  clearSunoGenerationRevisions,
  upsertGenerationFromEvent,
} from '$lib/queries/sunoGeneration';
import { onSunoGenerationFinished } from '$lib/studio/sunoGenerationTransitions';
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

  it('a terminal frame adds an Activity entry with every ready song', async () => {
    clearSunoGenerationRevisions();
    const queued = makeSunoGeneration({
      id: 'gen-frame-announcement',
      track_id: 'track-frame-announcement',
      status: 'queued',
      songs: [],
    });
    const queryClient = new QueryClient();
    queryClient.setQueryData(studioKeys.sunoGeneration(queued.id), queued);
    const handlers = deps(null);
    let announcement = Promise.resolve();
    const unsubscribe = onSunoGenerationFinished((generation) => {
      announcement = announceTerminalSunoGeneration(generation, handlers);
    });
    const payload: SunoGenerationUpdatedPayload = {
      generation_id: queued.id,
      track_id: queued.track_id,
      status: 'succeeded',
      revision: 1,
      error_code: null,
      songs: [
        { id: 'frame-song-1', status: 'complete' },
        { id: 'frame-song-2', status: 'complete' },
      ],
    };
    try {
      expect(upsertGenerationFromEvent(queryClient, payload)).toBe('applied');
      await announcement;
      expect(handlers.activity.list('user-1')).toMatchObject([
        { generationId: queued.id, readySongs: 2 },
      ]);
    } finally {
      unsubscribe();
      queryClient.clear();
      clearSunoGenerationRevisions();
    }
  });

  it('an uncached terminal frame creates one Activity entry with its ready songs', async () => {
    clearSunoGenerationRevisions();
    const queryClient = new QueryClient();
    const handlers = deps(null);
    let announcement = Promise.resolve();
    const unsubscribe = onSunoGenerationFinished((generation) => {
      announcement = announceTerminalSunoGeneration(generation, handlers);
    });
    const payload: SunoGenerationUpdatedPayload = {
      generation_id: 'gen-uncached-frame-announcement',
      track_id: 'track-uncached-frame-announcement',
      status: 'succeeded',
      revision: 1,
      error_code: null,
      songs: [
        { id: 'frame-song-1', status: 'complete' },
        { id: 'frame-song-2', status: 'complete' },
      ],
    };
    try {
      expect(upsertGenerationFromEvent(queryClient, payload)).toBe('unknown');
      await announcement;
      expect(handlers.activity.list('user-1')).toMatchObject([
        { generationId: payload.generation_id, readySongs: 2 },
      ]);
    } finally {
      unsubscribe();
      queryClient.clear();
      clearSunoGenerationRevisions();
    }
  });
});
