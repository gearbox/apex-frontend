import { afterEach, describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import type { InfiniteData } from '@tanstack/svelte-query';
import apiClient from '$lib/api/client';
import type { components } from '$lib/api/types';
import { studioKeys, studioScopes } from './studio';
import { studioMutationKeys } from './studioTracks';
import { fetchSunoTimingMutationOptions } from './sunoLink';
import {
  makeCursorPage,
  makeLyricsVersion,
  makePlanVersion,
  makeTimeline,
} from '../../mocks/factories/studio';
import {
  addMockStudioVersion,
  resetStudioMockStore,
  updateMockTrackAudio,
} from '../../mocks/handlers/studio';
import { addMockTimeline } from '../../mocks/fixtures/studioTimelines';
import {
  createTimelineMutationOptions,
  exportTimeline,
  setCurrentTimelineMutationOptions,
  type TimelineList,
} from './studioTimelines';

type TrackAudio = components['schemas']['TrackAudioOut'];
type AudioPage = components['schemas']['CursorPage_src.api.schemas.studio.TrackAudioOut_'];
type Timeline = components['schemas']['TimelineOut'];
type TimelineSummary = components['schemas']['TimelineSummaryOut'];

function summaryOf(timeline: Timeline): TimelineSummary {
  return {
    id: timeline.id,
    audio_version_id: timeline.audio_version_id,
    track_id: timeline.track_id,
    version_number: timeline.version_number,
    parent_id: timeline.parent_id,
    origin: timeline.origin,
    is_complete: timeline.is_complete,
    is_current: timeline.is_current,
    created_at: timeline.created_at,
  };
}

async function createAudio() {
  const projectId = 'project_mock_001';
  await apiClient.PUT('/v1/studio/projects/{project_id}', {
    params: { path: { project_id: projectId } },
    body: { release_kind: 'single' },
  });
  const trackResponse = await apiClient.POST('/v1/studio/projects/{project_id}/tracks', {
    params: { path: { project_id: projectId } },
    body: { title: 'Timeline query track' },
  });
  if (!trackResponse.data) throw new Error('Could not create track fixture.');
  const audioResponse = await apiClient.POST('/v1/studio/tracks/{track_id}/audio', {
    params: { path: { track_id: trackResponse.data.id } },
    body: { asset: 'upload:timeline-query-audio' },
  });
  if (!audioResponse.data) throw new Error('Could not create audio fixture.');
  return { trackId: trackResponse.data.id, audio: audioResponse.data };
}

afterEach(() => resetStudioMockStore());

describe('studio timeline queries and mutations', () => {
  it('a saved timeline joins the list, replays without a second row, and moves current', async () => {
    const { trackId, audio } = await createAudio();
    const section = { id: 'a', kind: 'verse', delivery: [], instrumental: false } as const;
    addMockStudioVersion(
      makePlanVersion({
        id: 'plan-save',
        track_id: trackId,
        content: { title: 'Plan', instrumental: false, references: [], sections: [section] },
      }),
    );
    updateMockTrackAudio(audio.id, (current) => ({ ...current, plan_version_id: 'plan-save' }));
    const first = makeTimeline({
      id: 'timeline-base',
      track_id: trackId,
      audio_version_id: audio.id,
      is_current: true,
    });
    addMockTimeline(first);
    const client = new QueryClient();
    const listKey = studioKeys.timelines(trackId, audio.id);
    client.setQueryData(listKey, makeCursorPage([summaryOf(first)], 50, false));
    client.setQueryData(studioKeys.timeline(trackId, first.id), first);
    const save = () =>
      client
        .getMutationCache()
        .build(client, createTimelineMutationOptions(client, trackId, audio.id))
        .execute({
          content: { sections: [{ section_id: 'a', start_ms: 0, end_ms: 1000 }], lines: [] },
          parent_id: first.id,
          make_current: true,
        });

    const saved = await save();
    expect(saved).toMatchObject({ created: true, timeline: { version_number: 2 } });
    const flags = () =>
      client.getQueryData<TimelineList>(listKey)?.items.map((item) => [item.id, item.is_current]);
    expect(flags()).toEqual([
      [saved.timeline.id, true],
      [first.id, false],
    ]);
    expect(client.getQueryData(studioKeys.timeline(trackId, first.id))).toMatchObject({
      is_current: false,
    });
    expect(client.getQueryData(studioKeys.timeline(trackId, saved.timeline.id))).toEqual(
      saved.timeline,
    );

    expect((await save()).created).toBe(false);
    expect(flags()).toHaveLength(2);
  });

  it('merges current timeline selection into timeline and audio caches', async () => {
    const { trackId, audio } = await createAudio();
    const first = makeTimeline({
      id: 'timeline-query-1',
      track_id: trackId,
      audio_version_id: audio.id,
      version_number: 1,
      is_current: true,
    });
    const second = makeTimeline({
      id: 'timeline-query-2',
      track_id: trackId,
      audio_version_id: audio.id,
      version_number: 2,
      parent_id: first.id,
      is_complete: true,
    });
    addMockTimeline(first);
    addMockTimeline(second);
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const audioPage: InfiniteData<AudioPage> = {
      pages: [makeCursorPage([audio], 30, false)],
      pageParams: [null],
    };
    const timelineList: TimelineList = makeCursorPage(
      [summaryOf(second), summaryOf(first)],
      50,
      false,
    );
    client.setQueryData(studioKeys.audio(trackId), audioPage);
    client.setQueryData(studioKeys.audioVersion(trackId, audio.id), audio);
    client.setQueryData(studioKeys.timelines(trackId, audio.id), timelineList);
    client.setQueryData(studioKeys.timeline(trackId, first.id), first);
    client.setQueryData(studioKeys.timeline(trackId, second.id), second);

    const options = setCurrentTimelineMutationOptions(client, trackId, audio.id);
    const mutation = client.getMutationCache().build(client, options);
    await mutation.execute(second.id);

    expect(
      client
        .getQueryData<TimelineList>(studioKeys.timelines(trackId, audio.id))
        ?.items.map((item) => item.is_current),
    ).toEqual([true, false]);
    expect(client.getQueryData(studioKeys.timeline(trackId, first.id))).toMatchObject({
      is_current: false,
    });
    expect(client.getQueryData(studioKeys.timeline(trackId, second.id))).toMatchObject({
      is_current: true,
    });
    expect(
      client.getQueryData<TrackAudio>(studioKeys.audioVersion(trackId, audio.id)),
    ).toMatchObject({
      current_timeline_id: second.id,
      timeline_complete: true,
    });
    expect(
      client.getQueryData<InfiniteData<AudioPage>>(studioKeys.audio(trackId))?.pages[0]?.items[0],
    ).toMatchObject({
      current_timeline_id: second.id,
      timeline_complete: true,
    });
  });

  it('shares Fetch timing’s track mutation key and scope', () => {
    const client = new QueryClient();
    const timelineOptions = setCurrentTimelineMutationOptions(client, 'track-a', 'audio-a');
    const timingOptions = fetchSunoTimingMutationOptions(client, 'track-a');
    expect(timelineOptions.mutationKey).toEqual(studioMutationKeys.trackAudio('track-a'));
    expect(timelineOptions.mutationKey).toEqual(timingOptions.mutationKey);
    expect(timelineOptions.scope).toEqual({ id: studioScopes.track('track-a') });
    expect(timelineOptions.scope).toEqual(timingOptions.scope);
  });

  it('exports on demand and returns contract warnings', async () => {
    const { trackId, audio } = await createAudio();
    addMockStudioVersion(
      makeLyricsVersion({
        id: 'lyrics-query-export',
        track_id: trackId,
        content: {
          language: 'en',
          sections: [{ section_id: 'section-a', lines: [{ text: 'Timed' }, { text: 'Untimed' }] }],
        },
      }),
    );
    updateMockTrackAudio(audio.id, (current) => ({
      ...current,
      lyrics_version_id: 'lyrics-query-export',
    }));
    const timeline = makeTimeline({
      id: 'timeline-query-export',
      track_id: trackId,
      audio_version_id: audio.id,
      content: {
        sections: [{ section_id: 'section-a', start_ms: 0, end_ms: 1000 }],
        lines: [
          {
            section_id: 'section-a',
            line_index: 0,
            start_ms: 100,
            end_ms: 500,
            words: [{ text: 'Timed', start_ms: 100, end_ms: 300, inferred: true }],
          },
        ],
      },
    });
    addMockTimeline(timeline);
    const result = await exportTimeline(timeline.id, 'lrc');
    expect(result.text).toContain('[00:00.10]<00:00.10>Timed');
    expect(result.warnings).toEqual([
      { code: 'untimed_lines', count: 1 },
      { code: 'inferred_word_timings', count: 1 },
    ]);
  });
});
