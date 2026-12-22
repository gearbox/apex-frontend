import { afterEach, describe, expect, it } from 'vitest';
import apiClient from '$lib/api/client';
import type { components } from '$lib/api/types';
import { makeLyricsVersion, makeTimeline } from '../factories/studio';
import { server } from '../server';
import { detailPeaksNotReadyHandler } from './library';
import { addMockStudioVersion, resetStudioMockStore, updateMockTrackAudio } from './studio';
import { addMockTimeline } from '../fixtures/studioTimelines';

type Timeline = components['schemas']['TimelineOut'];

async function createAudio(): Promise<{ trackId: string; audioId: string }> {
  const projectId = 'project_mock_001';
  await apiClient.PUT('/v1/studio/projects/{project_id}', {
    params: { path: { project_id: projectId } },
    body: { release_kind: 'single' },
  });
  const trackResponse = await apiClient.POST('/v1/studio/projects/{project_id}/tracks', {
    params: { path: { project_id: projectId } },
    body: { title: 'Timeline test' },
  });
  if (!trackResponse.data) throw new Error('Track fixture was not created.');
  const audioResponse = await apiClient.POST('/v1/studio/tracks/{track_id}/audio', {
    params: { path: { track_id: trackResponse.data.id } },
    body: { asset: 'upload:timeline-test-audio' },
  });
  if (!audioResponse.data) throw new Error('Audio fixture was not created.');
  return { trackId: trackResponse.data.id, audioId: audioResponse.data.id };
}

function makeTestTimeline(
  trackId: string,
  audioId: string,
  overrides: Partial<Timeline> = {},
): Timeline {
  return makeTimeline({
    id: 'timeline-test-1',
    track_id: trackId,
    audio_version_id: audioId,
    version_number: 1,
    content: {
      sections: [{ section_id: 'section-a', start_ms: 0, end_ms: 10_000 }],
      lines: [
        {
          section_id: 'section-a',
          line_index: 0,
          start_ms: 1000,
          end_ms: 3000,
          words: [{ text: 'hello', start_ms: 1000, end_ms: 1800, inferred: true }],
        },
      ],
    },
    ...overrides,
  });
}

afterEach(() => resetStudioMockStore());

describe('Studio timeline mock API', () => {
  it('lists newest first without documents and applies current-pointer changes', async () => {
    const { trackId, audioId } = await createAudio();
    const first = makeTestTimeline(trackId, audioId, { id: 'timeline-first', version_number: 1 });
    const second = makeTestTimeline(trackId, audioId, {
      id: 'timeline-second',
      version_number: 2,
      parent_id: first.id,
    });
    addMockTimeline(first);
    addMockTimeline(second);
    updateMockTrackAudio(audioId, (audio) => ({ ...audio, timeline_count: 2 }));

    const list = await apiClient.GET('/v1/studio/audio/{audio_id}/timelines', {
      params: { path: { audio_id: audioId }, query: { limit: 50 } },
    });
    expect(list.data?.items.map((timeline) => timeline.id)).toEqual([second.id, first.id]);
    expect(list.data?.items[0]).not.toHaveProperty('content');
    const current = await apiClient.PUT('/v1/studio/audio/{audio_id}/current-timeline', {
      params: { path: { audio_id: audioId } },
      body: { timeline_id: second.id },
    });
    expect(current.data).toMatchObject({
      current_timeline_id: second.id,
      timeline_complete: false,
    });
    const refreshed = await apiClient.GET('/v1/studio/audio/{audio_id}/timelines', {
      params: { path: { audio_id: audioId }, query: { limit: 50 } },
    });
    expect(refreshed.data?.items.find((timeline) => timeline.id === second.id)?.is_current).toBe(
      true,
    );
  });

  it('enforces current and child delete rules and removes a leaf', async () => {
    const { trackId, audioId } = await createAudio();
    const parent = makeTestTimeline(trackId, audioId, { id: 'timeline-parent' });
    const child = makeTestTimeline(trackId, audioId, {
      id: 'timeline-child',
      version_number: 2,
      parent_id: parent.id,
      is_current: true,
    });
    addMockTimeline(parent);
    addMockTimeline(child);
    updateMockTrackAudio(audioId, (audio) => ({
      ...audio,
      timeline_count: 2,
      current_timeline_id: child.id,
    }));

    const currentBlocked = await apiClient.DELETE('/v1/studio/timelines/{timeline_id}', {
      params: { path: { timeline_id: child.id } },
    });
    expect(currentBlocked.response.status).toBe(409);
    await apiClient.PUT('/v1/studio/audio/{audio_id}/current-timeline', {
      params: { path: { audio_id: audioId } },
      body: { timeline_id: null },
    });
    const parentBlocked = await apiClient.DELETE('/v1/studio/timelines/{timeline_id}', {
      params: { path: { timeline_id: parent.id } },
    });
    expect(parentBlocked.response.status).toBe(409);
    const deleted = await apiClient.DELETE('/v1/studio/timelines/{timeline_id}', {
      params: { path: { timeline_id: child.id } },
    });
    expect(deleted.response.status).toBe(204);
    const list = await apiClient.GET('/v1/studio/audio/{audio_id}/timelines', {
      params: { path: { audio_id: audioId }, query: { limit: 50 } },
    });
    expect(list.data?.items.map((timeline) => timeline.id)).toEqual([parent.id]);
  });

  it('exports timed lyrics and reports untimed lines and inferred words', async () => {
    const { trackId, audioId } = await createAudio();
    addMockStudioVersion(
      makeLyricsVersion({
        id: 'lyrics-timeline-test',
        track_id: trackId,
        content: {
          language: 'en',
          sections: [
            { section_id: 'section-a', lines: [{ text: 'hello there' }, { text: 'later' }] },
          ],
        },
      }),
    );
    updateMockTrackAudio(audioId, (audio) => ({
      ...audio,
      lyrics_version_id: 'lyrics-timeline-test',
    }));
    const timeline = makeTestTimeline(trackId, audioId);
    addMockTimeline(timeline);
    const result = await apiClient.GET('/v1/studio/timelines/{timeline_id}/exports/{format}', {
      params: { path: { timeline_id: timeline.id, format: 'lrc' } },
    });
    expect(result.data?.text).toContain('[00:01.00]<00:01.00>hello\n');
    expect(result.data?.warnings).toEqual([
      { code: 'untimed_lines', count: 1 },
      { code: 'inferred_word_timings', count: 1 },
    ]);
  });

  it('slices detail peaks to the requested 60-second window and can return peaks_not_ready', async () => {
    const result = await apiClient.GET('/v1/library/assets/{asset_ref}/peaks', {
      params: {
        path: { asset_ref: 'upload:timeline-test-audio' },
        query: { level: 'detail', from_ms: 60_000, to_ms: 120_000 },
      },
    });
    expect(result.data).toMatchObject({ level: 'detail', from_bucket: 3000, bucket_ms: 20 });
    expect((result.data as components['schemas']['AudioDetailPeaksResponse']).peaks).toHaveLength(
      6000,
    );
    server.use(detailPeaksNotReadyHandler);
    const unavailable = await apiClient.GET('/v1/library/assets/{asset_ref}/peaks', {
      params: {
        path: { asset_ref: 'upload:timeline-test-audio' },
        query: { level: 'detail', from_ms: 0, to_ms: 60_000 },
      },
    });
    expect(unavailable.response.status).toBe(409);
  });
});
