import type { QueryClient } from '@tanstack/svelte-query';
import apiClient from '$lib/api/client';
import { ApiRequestError, parseApiError, throwApiError } from '$lib/api/errors';
import type { components } from '$lib/api/types';
import { invalidateAfterUpload, invalidateLibraryAssetMetadata } from './library';
import { mergeTrackOut, reconcileTracks, studioMutationKeys } from './studioTracks';
import { studioKeys, studioScopes } from './studio';
import { noteSunoConnectionError } from './sunoLink';
import { sunoCoverAudioGone, sunoCoverStoredUpload } from '$lib/studio/sunoCover';

type TrackOut = components['schemas']['TrackOut'];
type TrackPatch = components['schemas']['TrackPatch'];
type ProjectProfileOut = components['schemas']['ProjectProfileOut'];
type ArtworkPut = components['schemas']['ArtworkPut'];
type TrackDetail = components['schemas']['TrackDetail'];
type SunoCoverImportVars = { trackId: string; audioId: string };

function trackWriteOptions<TVariables>(
  qc: QueryClient,
  projectId: string,
  mutationFn: (variables: TVariables) => Promise<TrackOut>,
  artwork = false,
) {
  return {
    mutationKey: studioMutationKeys.tracks(projectId),
    scope: { id: studioScopes.tracks(projectId) },
    mutationFn,
    onSuccess: (track: TrackOut) => {
      mergeTrackOut(qc, projectId, track);
      if (artwork) invalidateLibraryAssetMetadata(qc);
    },
    onSettled: () => reconcileTracks(qc, projectId),
  };
}

export function patchTrackTextsMutationOptions(qc: QueryClient, projectId: string) {
  return trackWriteOptions(
    qc,
    projectId,
    async ({ trackId, patch }: { trackId: string; patch: TrackPatch }) => {
      const { data, error, response } = await apiClient.PATCH('/v1/studio/tracks/{track_id}', {
        params: { path: { track_id: trackId } },
        body: patch,
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
  );
}

export function setTrackArtworkMutationOptions(qc: QueryClient, projectId: string) {
  return trackWriteOptions(
    qc,
    projectId,
    async ({ trackId, assetRef }: { trackId: string; assetRef: string }) => {
      const body: ArtworkPut = { asset: assetRef };
      const { data, error, response } = await apiClient.PUT(
        '/v1/studio/tracks/{track_id}/artwork',
        { params: { path: { track_id: trackId } }, body },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    true,
  );
}

export function clearTrackArtworkMutationOptions(qc: QueryClient, projectId: string) {
  return trackWriteOptions(
    qc,
    projectId,
    async ({ trackId }: { trackId: string }) => {
      const { data, error, response } = await apiClient.DELETE(
        '/v1/studio/tracks/{track_id}/artwork',
        { params: { path: { track_id: trackId } } },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    true,
  );
}

export function importSunoCoverMutationOptions(qc: QueryClient, projectId: string) {
  return {
    mutationKey: studioMutationKeys.tracks(projectId),
    scope: { id: studioScopes.tracks(projectId) },
    retry: false,
    mutationFn: async ({ audioId }: SunoCoverImportVars): Promise<TrackOut> => {
      const { data, error, response } = await apiClient.POST(
        '/v1/studio/audio/{audio_id}/artwork/imports/suno',
        { params: { path: { audio_id: audioId } }, body: {} },
      );
      if (error)
        throwApiError(error, 'Could not use the Suno cover', response.status, response.headers);
      return data;
    },
    onSuccess: (track: TrackOut) => mergeTrackOut(qc, projectId, track),
    onError: (error: unknown, { trackId }: SunoCoverImportVars) => {
      noteSunoConnectionError(qc, error);
      if (sunoCoverAudioGone(error))
        void qc.invalidateQueries({ queryKey: studioKeys.audio(trackId), exact: true });
    },
    onSettled: (_track: TrackOut | undefined, error: unknown) => {
      if (error == null || sunoCoverStoredUpload(error)) {
        invalidateAfterUpload(qc);
        invalidateLibraryAssetMetadata(qc);
      }
      reconcileTracks(qc, projectId);
    },
  };
}

function invalidateProjectTrackArtwork(qc: QueryClient, projectId: string): void {
  void qc.invalidateQueries({ queryKey: studioKeys.tracks(projectId), exact: true });
  for (const query of qc.getQueryCache().findAll({ queryKey: studioKeys.all })) {
    if (query.queryKey[1] !== 'track' || query.queryKey.length !== 3) continue;
    const detail = query.state.data as TrackDetail | undefined;
    if (detail?.library_project_id === projectId)
      void qc.invalidateQueries({ queryKey: query.queryKey, exact: true });
  }
}

function projectArtworkMutationOptions<TVariables>(
  qc: QueryClient,
  projectId: string,
  mutationFn: (variables: TVariables) => Promise<ProjectProfileOut>,
) {
  return {
    scope: { id: studioScopes.project(projectId) },
    mutationFn,
    onSuccess: (profile: ProjectProfileOut) => {
      qc.setQueryData(studioKeys.project(projectId), profile);
      void qc.invalidateQueries({ queryKey: studioKeys.projects() });
      invalidateProjectTrackArtwork(qc, projectId);
      invalidateLibraryAssetMetadata(qc);
    },
  };
}

export function setProjectArtworkMutationOptions(qc: QueryClient, projectId: string) {
  return projectArtworkMutationOptions(
    qc,
    projectId,
    async ({ assetRef }: { assetRef: string }) => {
      const body: ArtworkPut = { asset: assetRef };
      const { data, error, response } = await apiClient.PUT(
        '/v1/studio/projects/{project_id}/artwork',
        { params: { path: { project_id: projectId } }, body },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
  );
}

export function clearProjectArtworkMutationOptions(qc: QueryClient, projectId: string) {
  return projectArtworkMutationOptions(qc, projectId, async () => {
    const { data, error, response } = await apiClient.DELETE(
      '/v1/studio/projects/{project_id}/artwork',
      { params: { path: { project_id: projectId } } },
    );
    if (error) throw new ApiRequestError(parseApiError(error, response.status));
    return data;
  });
}
