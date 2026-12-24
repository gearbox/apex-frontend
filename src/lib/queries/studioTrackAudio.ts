import type { InfiniteData, QueryClient } from '@tanstack/svelte-query';
import apiClient from '$lib/api/client';
import { ApiRequestError, parseApiError } from '$lib/api/errors';
import type { components } from '$lib/api/types';
import { studioKeys, studioScopes } from './studio';
import { studioMutationKeys } from './studioTracks';
import { invalidateLibraryAssetMetadata } from './library';

export type TrackAudio = components['schemas']['TrackAudioOut'];
export type AudioPage = components['schemas']['CursorPage_src.api.schemas.studio.TrackAudioOut_'];
type TrackAudioCreate = components['schemas']['TrackAudioCreate'];
type TrackAudioPatch = components['schemas']['TrackAudioPatch'];
type TrackDetail = components['schemas']['TrackDetail'];

export function trackAudioInfiniteQueryOptions(trackId: string) {
  return {
    queryKey: studioKeys.audio(trackId),
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }: { pageParam: string | null }) => {
      const { data, error, response } = await apiClient.GET('/v1/studio/tracks/{track_id}/audio', {
        params: {
          path: { track_id: trackId },
          query: { limit: 30, cursor: pageParam },
        },
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    getNextPageParam: (page: AudioPage) => page.next_cursor ?? undefined,
    staleTime: 30_000,
  };
}

export function upsertAudio(
  data: InfiniteData<AudioPage> | undefined,
  audio: TrackAudio,
  options: { prepend: boolean },
): InfiniteData<AudioPage> | undefined {
  if (!data || data.pages.length === 0) return data;
  const existingPageIndex = data.pages.findIndex((page) =>
    page.items.some((item) => item.id === audio.id),
  );
  const pages =
    existingPageIndex >= 0
      ? data.pages.map((page, index) =>
          index === existingPageIndex
            ? { ...page, items: page.items.map((item) => (item.id === audio.id ? audio : item)) }
            : page,
        )
      : options.prepend
        ? data.pages.map((page, index) =>
            index === 0 ? { ...page, items: [audio, ...page.items] } : page,
          )
        : data.pages;
  return { ...data, pages };
}

export function removeAudio(
  data: InfiniteData<AudioPage> | undefined,
  id: string,
): InfiniteData<AudioPage> | undefined {
  if (!data) return data;
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.filter((audio) => audio.id !== id),
    })),
  };
}

export function markCurrentAudio(
  data: InfiniteData<AudioPage> | undefined,
  id: string | null,
): InfiniteData<AudioPage> | undefined {
  if (!data) return data;
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.map((audio) => ({ ...audio, is_current: audio.id === id })),
    })),
  };
}

function cachedProjectId(qc: QueryClient, trackId: string): string | null {
  return qc.getQueryData<TrackDetail>(studioKeys.track(trackId))?.library_project_id ?? null;
}

export function reconcileTrackAudio(
  qc: QueryClient,
  projectId: string | null,
  trackId: string,
): void {
  if (qc.isMutating({ mutationKey: studioMutationKeys.trackAudio(trackId) }) > 1) return;
  void qc.invalidateQueries({ queryKey: studioKeys.audio(trackId), exact: true });
  void qc.invalidateQueries({ queryKey: studioKeys.track(trackId), exact: true });
  void qc.invalidateQueries({ queryKey: studioKeys.timelinesAll(trackId) });
  void qc.invalidateQueries({ queryKey: studioKeys.audioVersions(trackId) });
  if (projectId) void qc.invalidateQueries({ queryKey: studioKeys.tracks(projectId) });
}

export function attachAudioMutationOptions(qc: QueryClient, trackId: string) {
  return {
    mutationKey: studioMutationKeys.trackAudio(trackId),
    scope: { id: studioScopes.track(trackId) },
    mutationFn: async (body: TrackAudioCreate) => {
      const { data, error, response } = await apiClient.POST('/v1/studio/tracks/{track_id}/audio', {
        params: { path: { track_id: trackId } },
        body,
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    onSuccess: (audio: TrackAudio) => {
      invalidateLibraryAssetMetadata(qc);
      qc.setQueryData<InfiniteData<AudioPage>>(studioKeys.audio(trackId), (old) =>
        upsertAudio(old, audio, { prepend: true }),
      );
    },
    onSettled: () => reconcileTrackAudio(qc, cachedProjectId(qc, trackId), trackId),
  };
}

export function patchAudioMutationOptions(qc: QueryClient, trackId: string) {
  return {
    mutationKey: studioMutationKeys.trackAudio(trackId),
    scope: { id: studioScopes.track(trackId) },
    mutationFn: async ({ id, patch }: { id: string; patch: TrackAudioPatch }) => {
      const { data, error, response } = await apiClient.PATCH('/v1/studio/audio/{audio_id}', {
        params: { path: { audio_id: id } },
        body: patch,
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    onSuccess: (audio: TrackAudio) => {
      qc.setQueryData<InfiniteData<AudioPage>>(studioKeys.audio(trackId), (old) =>
        upsertAudio(old, audio, { prepend: false }),
      );
    },
    onSettled: () => reconcileTrackAudio(qc, cachedProjectId(qc, trackId), trackId),
  };
}

export function deleteAudioMutationOptions(qc: QueryClient, trackId: string) {
  return {
    mutationKey: studioMutationKeys.trackAudio(trackId),
    scope: { id: studioScopes.track(trackId) },
    mutationFn: async ({ id }: { id: string }) => {
      const { error, response } = await apiClient.DELETE('/v1/studio/audio/{audio_id}', {
        params: { path: { audio_id: id } },
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
    },
    onSuccess: (_: void, { id }: { id: string }) => {
      invalidateLibraryAssetMetadata(qc);
      qc.setQueryData<InfiniteData<AudioPage>>(studioKeys.audio(trackId), (old) =>
        removeAudio(old, id),
      );
      qc.removeQueries({ queryKey: studioKeys.timelines(trackId, id), exact: true });
      qc.removeQueries({ queryKey: studioKeys.audioVersion(trackId, id), exact: true });
      qc.removeQueries({
        predicate: (query) => {
          if (query.queryKey[0] !== 'studio' || query.queryKey[1] !== 'track') return false;
          if (query.queryKey[2] !== trackId || query.queryKey[3] !== 'timeline') return false;
          const timeline = query.state.data as { audio_version_id?: unknown } | undefined;
          return timeline?.audio_version_id === id;
        },
      });
    },
    onSettled: () => reconcileTrackAudio(qc, cachedProjectId(qc, trackId), trackId),
  };
}

export function setCurrentAudioMutationOptions(
  qc: QueryClient,
  projectId: string,
  trackId: string,
) {
  return {
    mutationKey: studioMutationKeys.trackAudio(trackId),
    scope: { id: studioScopes.track(trackId) },
    mutationFn: async (audioVersionId: string | null) => {
      const body: components['schemas']['CurrentPut'] = { audio_version_id: audioVersionId };
      const { data, error, response } = await apiClient.PUT(
        '/v1/studio/tracks/{track_id}/current',
        { params: { path: { track_id: trackId } }, body },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    onSuccess: (track: components['schemas']['TrackOut'], audioVersionId: string | null) => {
      qc.setQueryData<InfiniteData<AudioPage>>(studioKeys.audio(trackId), (old) =>
        markCurrentAudio(old, audioVersionId),
      );
      const currentAudio = qc
        .getQueryData<InfiniteData<AudioPage>>(studioKeys.audio(trackId))
        ?.pages.flatMap((page) => page.items)
        .find((audio) => audio.id === audioVersionId);
      qc.setQueryData<TrackDetail>(studioKeys.track(trackId), (old) =>
        old
          ? {
              ...old,
              ...track,
              current_audio_version_id: audioVersionId,
              current_audio: audioVersionId === null ? null : (currentAudio ?? old.current_audio),
            }
          : undefined,
      );
    },
    onSettled: () => reconcileTrackAudio(qc, projectId, trackId),
  };
}
