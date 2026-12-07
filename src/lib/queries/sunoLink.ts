import type { InfiniteData, QueryClient } from '@tanstack/svelte-query';
import apiClient from '$lib/api/client';
import { ApiRequestError, throwApiError } from '$lib/api/errors';
import type { components } from '$lib/api/types';
import { safeReturnPath } from '$lib/utils/returnPath';
import { invalidateAfterUpload, invalidateLibraryAssetMetadata } from './library';
import { studioKeys, studioScopes } from './studio';
import { studioMutationKeys } from './studioTracks';
import { reconcileTrackAudio, upsertAudio, type AudioPage } from './studioTrackAudio';
import { reconcileTrackDocuments } from './studioDocumentReconcile';

export type SunoConnection = components['schemas']['SunoConnectionOut'];
export type SunoSongPage = components['schemas']['SunoSongPageOut'];
export type SunoSongDetail = components['schemas']['SunoSongDetailOut'];
// OpenAPI marks defaulted fields required; the API accepts them omitted.
type WireImportBody = components['schemas']['SunoSongImportRequest'];
export type SunoImportBody = Pick<WireImportBody, 'song_id' | 'documents'> &
  Partial<Omit<WireImportBody, 'song_id' | 'documents'>>;
export type SunoImportOut = components['schemas']['SunoSongImportOut'];
export type SunoState = 'loading' | 'off' | 'not_connected' | 'reauth' | 'active' | 'error';
export const sunoKeys = {
  all: ['suno'] as const,
  connection: () => [...sunoKeys.all, 'connection'] as const,
  songs: () => [...sunoKeys.all, 'songs'] as const,
  account: () => [...sunoKeys.all, 'account'] as const,
  voices: () => [...sunoKeys.all, 'voices'] as const,
  voicePage: (collection: 'own' | 'loved', query: string) =>
    [...sunoKeys.voices(), 'page', collection, query] as const,
  voice: (id: string) => [...sunoKeys.voices(), 'id', id] as const,
};
export function sunoConnectionQueryOptions() {
  return {
    queryKey: sunoKeys.connection(),
    queryFn: async (): Promise<SunoConnection | null> => {
      // The OpenAPI route omits error responses; normalize the fetch result before inspecting them.
      const { data, error, response } = (await apiClient.GET('/v1/integrations/suno')) as {
        data?: SunoConnection;
        error?: unknown;
        response: Response;
      };
      if (error) {
        if (response.status === 404 && (error as { error?: string }).error === 'not_found')
          return null;
        throwApiError(error, 'Could not load Suno connection', response.status, response.headers);
      }
      if (!data)
        throwApiError(error, 'Could not load Suno connection', response.status, response.headers);
      return data;
    },
    retry: (count: number, error: unknown) =>
      !(error instanceof ApiRequestError && error.status_code === 404) && count < 1,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  };
}
export function sunoState(query: {
  data?: SunoConnection | null;
  isLoadingError: boolean;
  isPending: boolean;
}): SunoState {
  if (query.isPending) return 'loading';
  if (query.isLoadingError || query.data === undefined) return 'error';
  if (query.data === null) return 'off';
  if (!query.data.connected) return 'not_connected';
  return query.data.status === 'reauth_required' ? 'reauth' : 'active';
}
export function sunoSongsInfiniteQueryOptions() {
  return {
    queryKey: sunoKeys.songs(),
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }: { pageParam: string | null }) => {
      const { data, error, response } = await apiClient.GET('/v1/integrations/suno/songs', {
        params: { query: { limit: 20, cursor: pageParam } },
      });
      if (error)
        throwApiError(error, 'Could not load Suno songs', response.status, response.headers);
      return data;
    },
    getNextPageParam: (page: SunoSongPage) => page.next_cursor ?? undefined,
    staleTime: 30_000,
  };
}
/** Read a single song without placing its user supplied text in the query cache. */
export async function readSunoSong(songId: string): Promise<SunoSongDetail> {
  const { data, error, response } = await apiClient.GET('/v1/integrations/suno/songs/{song_id}', {
    params: { path: { song_id: songId } },
  });
  if (error) throwApiError(error, 'Could not read Suno song', response.status, response.headers);
  return data;
}
export async function startSunoConnect(
  returnTo: string,
  options: { generate?: boolean; navigate?: (url: string) => void } = {},
): Promise<void> {
  const return_to = safeReturnPath(returnTo);
  if (!return_to) throw new Error('Invalid Suno return path');
  // The OpenAPI generator marks the backend's defaulted `generate` required; omit it deliberately.
  const body = {
    return_to,
    ...(options.generate === true ? { generate: true } : {}),
  } as components['schemas']['SunoAuthorizeRequest'];
  const { data, error, response } = await apiClient.POST('/v1/integrations/suno/authorize', {
    body,
    credentials: 'include',
  });
  if (error) throwApiError(error, 'Could not connect Suno', response.status, response.headers);
  (options.navigate ?? ((url) => window.location.assign(url)))(data.authorization_url);
}
export function disconnectSunoMutationOptions(qc: QueryClient) {
  return {
    mutationFn: async () => {
      const { error, response } = (await apiClient.DELETE('/v1/integrations/suno')) as {
        error?: unknown;
        response: Response;
      };
      if (error)
        throwApiError(error, 'Could not disconnect Suno', response.status, response.headers);
    },
    onSuccess: () => {
      qc.setQueryData<SunoConnection>(sunoKeys.connection(), {
        connected: false,
        status: null,
        scopes: null,
        connected_at: null,
        can_generate: false,
      });
      qc.removeQueries({ queryKey: sunoKeys.songs() });
      qc.removeQueries({ queryKey: sunoKeys.voices() });
    },
    onError: (error: unknown) => noteSunoConnectionError(qc, error),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: sunoKeys.connection() });
    },
  };
}
export interface SunoImportResponse {
  status: 200 | 201;
  result: SunoImportOut;
}
export function applySunoAudioResult(
  qc: QueryClient,
  projectId: string,
  trackId: string,
  response: SunoImportResponse,
): void {
  if (response.status !== 201) return;
  qc.setQueryData<InfiniteData<AudioPage>>(studioKeys.audio(trackId), (old) =>
    upsertAudio(old, response.result.audio, { prepend: true }),
  );
  invalidateLibraryAssetMetadata(qc);
  if (!response.result.reused_asset) invalidateAfterUpload(qc);
  reconcileTrackAudio(qc, projectId, trackId);
}
export function importSunoSongMutationOptions(qc: QueryClient, projectId: string, trackId: string) {
  return {
    mutationKey: studioMutationKeys.trackAudio(trackId),
    scope: { id: studioScopes.track(trackId) },
    retry: false,
    mutationFn: async (body: SunoImportBody): Promise<SunoImportResponse> => {
      const { data, error, response } = await apiClient.POST(
        '/v1/studio/tracks/{track_id}/imports/suno-song',
        { params: { path: { track_id: trackId } }, body: body as WireImportBody },
      );
      if (error)
        throwApiError(error, 'Could not import Suno song', response.status, response.headers);
      return { status: response.status as 200 | 201, result: data };
    },
    onSuccess: (response: SunoImportResponse, body: SunoImportBody) => {
      if (response.status !== 201) return;
      applySunoAudioResult(qc, projectId, trackId, response);
      if (body.documents === 'import') reconcileTrackDocuments(qc, projectId, trackId);
    },
    onError: (error: unknown) => noteSunoConnectionError(qc, error),
  };
}
export function fetchSunoTimingMutationOptions(qc: QueryClient, trackId: string) {
  return {
    mutationKey: studioMutationKeys.trackAudio(trackId),
    scope: { id: studioScopes.track(trackId) },
    mutationFn: async (audioId: string) => {
      const { data, error, response } = await apiClient.POST(
        '/v1/studio/audio/{audio_id}/timelines/imports/suno',
        { params: { path: { audio_id: audioId } }, body: {} },
      );
      if (error)
        throwApiError(error, 'Could not fetch Suno timing', response.status, response.headers);
      return data;
    },
    onError: (error: unknown) => noteSunoConnectionError(qc, error),
    onSettled: () =>
      reconcileTrackAudio(
        qc,
        qc.getQueryData<components['schemas']['TrackDetail']>(studioKeys.track(trackId))
          ?.library_project_id ?? null,
        trackId,
      ),
  };
}
export function noteSunoConnectionError(qc: QueryClient, error: unknown): void {
  if (
    !(error instanceof ApiRequestError) ||
    !['suno_not_connected', 'suno_reauth_required'].includes(error.error)
  )
    return;
  void qc.invalidateQueries({ queryKey: sunoKeys.connection() });
  qc.removeQueries({ queryKey: sunoKeys.songs() });
  qc.removeQueries({ queryKey: sunoKeys.voices() });
}
