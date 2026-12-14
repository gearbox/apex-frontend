import type { QueryClient } from '@tanstack/svelte-query';
import apiClient from '$lib/api/client';
import { ApiRequestError, parseApiError } from '$lib/api/errors';
import type { components } from '$lib/api/types';
import { studioKeys, studioScopes } from './studio';
import { studioMutationKeys } from './studioTracks';
import type { ReleaseForm, TrackRelease } from '$lib/studio/releases';
import { compareReleases } from '$lib/studio/releases';

export type { ReleaseDestination, TrackRelease } from '$lib/studio/releases';
export type TrackReleaseList = components['schemas']['TrackReleaseList'];
export type TrackReleaseCreate = components['schemas']['TrackReleaseCreate'];
export type TrackReleasePatch = components['schemas']['TrackReleasePatch'];

export function trackReleasesQueryOptions(trackId: string) {
  return {
    queryKey: studioKeys.releases(trackId),
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET(
        '/v1/studio/tracks/{track_id}/releases',
        { params: { path: { track_id: trackId } } },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    staleTime: 30_000,
  };
}

export function sortReleases(items: readonly TrackRelease[]): TrackRelease[] {
  return [...items].sort(compareReleases);
}

export function upsertRelease(
  current: TrackReleaseList | undefined,
  release: TrackRelease,
): TrackReleaseList {
  const items = current?.items ?? [];
  return {
    items: sortReleases([...items.filter((item) => item.id !== release.id), release]),
  };
}

export function removeRelease(
  current: TrackReleaseList | undefined,
  releaseId: string,
): TrackReleaseList | undefined {
  if (!current) return current;
  return { items: current.items.filter((release) => release.id !== releaseId) };
}

export function reconcileReleases(qc: QueryClient, trackId: string): void {
  if (qc.isMutating({ mutationKey: studioMutationKeys.trackReleases(trackId) }) > 1) return;
  void qc.invalidateQueries({ queryKey: studioKeys.releases(trackId), exact: true });
  // The audio panel's Released chips come from this list; refresh its versions too.
  void qc.invalidateQueries({ queryKey: studioKeys.audio(trackId), exact: true });
}

export function releaseCreateBody(form: ReleaseForm): TrackReleaseCreate {
  return {
    destination: form.destination,
    label: form.label.trim() || null,
    url: form.destination === 'offline' ? null : form.url,
    released_on: form.released_on || null,
    audio_version_id: form.audio_version_id || null,
    note: form.note.trim() || null,
  };
}

export function createReleaseMutationOptions(qc: QueryClient, trackId: string) {
  return {
    mutationKey: studioMutationKeys.trackReleases(trackId),
    scope: { id: studioScopes.track(trackId) },
    mutationFn: async (body: TrackReleaseCreate) => {
      const { data, error, response } = await apiClient.POST(
        '/v1/studio/tracks/{track_id}/releases',
        { params: { path: { track_id: trackId } }, body },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    onSuccess: (release: TrackRelease) => {
      qc.setQueryData<TrackReleaseList>(studioKeys.releases(trackId), (current) =>
        upsertRelease(current, release),
      );
    },
    onSettled: () => reconcileReleases(qc, trackId),
  };
}

export function patchReleaseMutationOptions(qc: QueryClient, trackId: string) {
  return {
    mutationKey: studioMutationKeys.trackReleases(trackId),
    scope: { id: studioScopes.track(trackId) },
    mutationFn: async ({ id, patch }: { id: string; patch: TrackReleasePatch }) => {
      const { data, error, response } = await apiClient.PATCH('/v1/studio/releases/{release_id}', {
        params: { path: { release_id: id } },
        body: patch,
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    onSuccess: (release: TrackRelease) => {
      // trackId is captured by this mutation instance so a late response cannot touch another page.
      qc.setQueryData<TrackReleaseList>(studioKeys.releases(trackId), (current) =>
        upsertRelease(current, release),
      );
    },
    onSettled: () => reconcileReleases(qc, trackId),
  };
}

export function deleteReleaseMutationOptions(qc: QueryClient, trackId: string) {
  return {
    mutationKey: studioMutationKeys.trackReleases(trackId),
    scope: { id: studioScopes.track(trackId) },
    mutationFn: async ({ id }: { id: string }) => {
      const { error, response } = await apiClient.DELETE('/v1/studio/releases/{release_id}', {
        params: { path: { release_id: id } },
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
    },
    onMutate: async ({ id }: { id: string }) => {
      const queryKey = studioKeys.releases(trackId);
      await qc.cancelQueries({ queryKey, exact: true });
      const release = qc
        .getQueryData<TrackReleaseList>(queryKey)
        ?.items.find((item) => item.id === id);
      qc.setQueryData<TrackReleaseList>(queryKey, (current) => removeRelease(current, id));
      return { release };
    },
    onError: (
      _error: unknown,
      _variables: { id: string },
      context?: { release?: TrackRelease },
    ) => {
      if (!context?.release) return;
      qc.setQueryData<TrackReleaseList>(studioKeys.releases(trackId), (current) =>
        upsertRelease(current, context.release!),
      );
    },
    onSettled: () => reconcileReleases(qc, trackId),
  };
}
