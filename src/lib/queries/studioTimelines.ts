import type { InfiniteData, QueryClient } from '@tanstack/svelte-query';
import apiClient from '$lib/api/client';
import { ApiRequestError, parseApiError } from '$lib/api/errors';
import type { components } from '$lib/api/types';
import {
  reconcileTrackAudio,
  upsertAudio,
  type AudioPage,
  type TrackAudio,
} from './studioTrackAudio';
import { studioKeys, studioScopes } from './studio';
import { studioMutationKeys } from './studioTracks';

export type TimelineSummary = components['schemas']['TimelineSummaryOut'];
export type TimelineList =
  components['schemas']['CursorPage_src.api.schemas.studio.TimelineSummaryOut_'];
type Timeline = components['schemas']['TimelineOut'];
export type TimelineExport = components['schemas']['TimelineExportOut'];
export type TimelineFormat = 'lrc' | 'srt';

export function audioVersionQueryOptions(trackId: string, audioId: string) {
  return {
    queryKey: studioKeys.audioVersion(trackId, audioId),
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET('/v1/studio/audio/{audio_id}', {
        params: { path: { audio_id: audioId } },
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
  };
}

export function timelinesQueryOptions(trackId: string, audioId: string) {
  return {
    queryKey: studioKeys.timelines(trackId, audioId),
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET(
        '/v1/studio/audio/{audio_id}/timelines',
        { params: { path: { audio_id: audioId }, query: { limit: 50 } } },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      if (import.meta.env.DEV && (data.has_more || data.next_cursor != null)) {
        console.warn('Timeline list exceeded the per-audio version limit of 50.');
      }
      return data;
    },
    staleTime: 30_000,
  };
}

export function timelineQueryOptions(trackId: string, timelineId: string) {
  return {
    queryKey: studioKeys.timeline(trackId, timelineId),
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET('/v1/studio/timelines/{timeline_id}', {
        params: { path: { timeline_id: timelineId } },
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    staleTime: Infinity,
  };
}

function applyCurrentTimeline(
  timelines: readonly TimelineSummary[],
  timelineId: string | null,
): TimelineSummary[] {
  return timelines.map((timeline) => ({ ...timeline, is_current: timeline.id === timelineId }));
}

function applyTimelineRemoved(
  timelines: readonly TimelineSummary[],
  timelineId: string,
): TimelineSummary[] {
  return timelines.filter((timeline) => timeline.id !== timelineId);
}

function reconcileTimelines(qc: QueryClient, trackId: string, audioId: string): void {
  if (qc.isMutating({ mutationKey: studioMutationKeys.trackAudio(trackId) }) > 1) return;
  const projectId =
    qc.getQueryData<components['schemas']['TrackDetail']>(studioKeys.track(trackId))
      ?.library_project_id ?? null;
  reconcileTrackAudio(qc, projectId, trackId);
  void qc.invalidateQueries({ queryKey: studioKeys.timelines(trackId, audioId), exact: true });
  void qc.invalidateQueries({ queryKey: studioKeys.audioVersion(trackId, audioId), exact: true });
}

export function setCurrentTimelineMutationOptions(
  qc: QueryClient,
  trackId: string,
  audioId: string,
) {
  return {
    mutationKey: studioMutationKeys.trackAudio(trackId),
    scope: { id: studioScopes.track(trackId) },
    mutationFn: async (timelineId: string | null) => {
      const body: components['schemas']['CurrentTimelinePut'] = { timeline_id: timelineId };
      const { data, error, response } = await apiClient.PUT(
        '/v1/studio/audio/{audio_id}/current-timeline',
        { params: { path: { audio_id: audioId } }, body },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    onSuccess: (audio: TrackAudio, timelineId: string | null) => {
      const timelineKey = studioKeys.timelines(trackId, audioId);
      const previousTimelineId = qc
        .getQueryData<TimelineList>(timelineKey)
        ?.items.find((timeline) => timeline.is_current)?.id;
      qc.setQueryData<TimelineList>(timelineKey, (old) =>
        old ? { ...old, items: applyCurrentTimeline(old.items, timelineId) } : old,
      );
      if (previousTimelineId && previousTimelineId !== timelineId) {
        qc.setQueryData<Timeline>(studioKeys.timeline(trackId, previousTimelineId), (old) =>
          old ? { ...old, is_current: false } : old,
        );
      }
      if (timelineId) {
        qc.setQueryData<Timeline>(studioKeys.timeline(trackId, timelineId), (old) =>
          old ? { ...old, is_current: true } : old,
        );
      }
      qc.setQueryData(studioKeys.audioVersion(trackId, audioId), audio);
      qc.setQueryData<InfiniteData<AudioPage>>(studioKeys.audio(trackId), (old) =>
        upsertAudio(old, audio, { prepend: false }),
      );
    },
    onSettled: () => reconcileTimelines(qc, trackId, audioId),
  };
}

export function deleteTimelineMutationOptions(qc: QueryClient, trackId: string, audioId: string) {
  return {
    mutationKey: studioMutationKeys.trackAudio(trackId),
    scope: { id: studioScopes.track(trackId) },
    mutationFn: async (timelineId: string) => {
      const { error, response } = await apiClient.DELETE('/v1/studio/timelines/{timeline_id}', {
        params: { path: { timeline_id: timelineId } },
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
    },
    onSuccess: (_: void, timelineId: string) => {
      qc.setQueryData<TimelineList>(studioKeys.timelines(trackId, audioId), (old) =>
        old ? { ...old, items: applyTimelineRemoved(old.items, timelineId) } : old,
      );
      qc.removeQueries({ queryKey: studioKeys.timeline(trackId, timelineId), exact: true });
    },
    onError: (error: unknown, timelineId: string) => {
      if (!(error instanceof ApiRequestError) || error.error !== 'timeline_not_found') return;
      qc.setQueryData<TimelineList>(studioKeys.timelines(trackId, audioId), (old) =>
        old ? { ...old, items: applyTimelineRemoved(old.items, timelineId) } : old,
      );
      qc.removeQueries({ queryKey: studioKeys.timeline(trackId, timelineId), exact: true });
    },
    onSettled: () => reconcileTimelines(qc, trackId, audioId),
  };
}

/** Exports are derived text and are intentionally fetched only for a user action. */
export async function exportTimeline(
  timelineId: string,
  format: TimelineFormat,
  signal?: AbortSignal,
): Promise<TimelineExport> {
  const { data, error, response } = await apiClient.GET(
    '/v1/studio/timelines/{timeline_id}/exports/{format}',
    { params: { path: { timeline_id: timelineId, format } }, signal },
  );
  if (error) throw new ApiRequestError(parseApiError(error, response.status));
  return data;
}
