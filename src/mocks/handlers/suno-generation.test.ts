import { afterEach, describe, expect, it } from 'vitest';
import apiClient from '$lib/api/client';
import { advanceSunoGeneration, setSunoMockAutoAdvance } from './studio';

afterEach(() => setSunoMockAutoAdvance(true));

describe('Suno generation mock progression', () => {
  it('advances queued, streaming, and completed states without timers', async () => {
    setSunoMockAutoAdvance(false);
    const createdProject = await apiClient.POST('/v1/library/projects', {
      body: { name: 'Suno mock progression' },
    });
    const projectId = (createdProject.data as { id?: string } | undefined)?.id;
    expect(projectId).toBeTruthy();
    if (!projectId) return;

    await apiClient.PUT('/v1/studio/projects/{project_id}', {
      params: { path: { project_id: projectId } },
      body: { release_kind: 'single', artist_id: null, concept: null },
    });
    const createdTrack = await apiClient.POST('/v1/studio/projects/{project_id}/tracks', {
      params: { path: { project_id: projectId } },
      body: { title: 'Song' },
    });
    const trackId = (createdTrack.data as { id?: string } | undefined)?.id;
    expect(trackId).toBeTruthy();
    if (!trackId) return;

    const createdPlan = await apiClient.POST('/v1/studio/tracks/{track_id}/versions', {
      params: { path: { track_id: trackId } },
      body: {
        kind: 'plan',
        make_current: true,
        content: {
          title: 'Song',
          instrumental: false,
          references: [],
          sections: [{ id: 'verse', kind: 'verse', delivery: [], instrumental: false }],
          global_style: { tags: ['pop'], avoid: [] },
        },
      },
    });
    const planVersionId = (createdPlan.data as { version?: { id: string } } | undefined)?.version
      ?.id;
    expect(planVersionId).toBeTruthy();
    if (!planVersionId) return;

    const generated = await apiClient.POST('/v1/studio/tracks/{track_id}/suno-generations', {
      params: { path: { track_id: trackId }, header: { 'Idempotency-Key': crypto.randomUUID() } },
      body: { plan_version_id: planVersionId, lyrics_version_id: null },
    });
    expect(generated.response.status).toBe(202);
    expect(generated.data?.status).toBe('queued');

    const submitted = advanceSunoGeneration(generated.data!.id, 'submitted');
    expect(submitted?.status).toBe('submitted');
    expect(submitted?.songs.every((song) => song.status === 'pending')).toBe(true);
    const streaming = advanceSunoGeneration(generated.data!.id, 'streaming');
    expect(
      streaming?.songs.every(
        (song) => song.status === 'streaming' && !('stream_url' in song) && song.song_url !== null,
      ),
    ).toBe(true);
    const complete = advanceSunoGeneration(generated.data!.id, 'complete');
    expect(complete?.status).toBe('succeeded');
    expect(complete?.songs.every((song) => song.status === 'complete')).toBe(true);
  });
});
