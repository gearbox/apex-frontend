import type { InfiniteData, QueryClient } from '@tanstack/svelte-query';
import apiClient from '$lib/api/client';
import { ApiRequestError, throwApiError } from '$lib/api/errors';
import type { SunoGenerationUpdatedPayload } from '$lib/api/events';
import type { components } from '$lib/api/types';
import { notifySunoGenerationFinished } from '$lib/studio/sunoGenerationTransitions';
import {
  applySunoAudioResult,
  noteSunoConnectionError,
  type SunoConnection,
  type SunoImportResponse,
  type SunoState,
  sunoKeys,
} from './sunoLink';
import { studioKeys, studioScopes } from './studio';
import { studioMutationKeys } from './studioTracks';

export type SunoAccount = components['schemas']['SunoAccountOut'];
export type SunoGeneration = components['schemas']['SunoGenerationOut'];
export type SunoSongVersion = components['schemas']['SunoSongVersionOut'];
export type SunoGenerationCreate = components['schemas']['SunoGenerationCreate'];
type SunoKeepBody = Pick<components['schemas']['SunoSongKeepRequest'], 'timing'> &
  Partial<Pick<components['schemas']['SunoSongKeepRequest'], 'confirm_download_credit'>>;
export type GenerationPage =
  components['schemas']['CursorPage_src.api.schemas.studio_suno.SunoGenerationOut_'];
type GenerationList = InfiniteData<GenerationPage>;

interface SunoStatusQuery {
  isError: boolean;
  error: unknown;
  refetch: () => Promise<unknown>;
}

export const sunoGenerationMutationKey = (trackId: string) =>
  ['studio', 'mutation', 'suno-generation', trackId] as const;

const frameRevisions = new Map<string, number>();

function isActiveStatus(status: SunoGeneration['status']): boolean {
  return status === 'queued' || status === 'submitted';
}

function isTerminalStatus(status: SunoGeneration['status']): boolean {
  return status === 'succeeded' || status === 'failed';
}

function isNoRetryError(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status_code >= 400 && error.status_code < 500;
}

function listKey(trackId: string) {
  return studioKeys.sunoGenerations(trackId);
}

function mergeGenerationIntoList(
  data: GenerationList | undefined,
  incoming: SunoGeneration,
  prepend: boolean,
): GenerationList | undefined {
  if (!data || data.pages.length === 0) {
    if (!prepend) return data;
    return {
      pages: [{ items: [incoming], limit: 20, has_more: false, next_cursor: null }],
      pageParams: [null],
    };
  }
  let found = false;
  const pages = data.pages.map((page) => ({
    ...page,
    items: page.items.map((item) => {
      if (item.id !== incoming.id) return item;
      found = true;
      return incoming;
    }),
  }));
  if (!found && prepend) {
    const first = pages[0];
    if (first) pages[0] = { ...first, items: [incoming, ...first.items].slice(0, first.limit) };
  }
  return { ...data, pages };
}

function patchGenerationInList(
  data: GenerationList | undefined,
  generationId: string,
  patch: (generation: SunoGeneration) => SunoGeneration | null,
): GenerationList | undefined {
  if (!data) return data;
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.flatMap((generation) => {
        if (generation.id !== generationId) return [generation];
        const updated = patch(generation);
        return updated ? [updated] : [];
      }),
    })),
  };
}

export function cachedGeneration(
  qc: QueryClient,
  id: string,
  trackId?: string,
): SunoGeneration | undefined {
  const detail = qc.getQueryData<SunoGeneration>(studioKeys.sunoGeneration(id));
  if (detail) return detail;
  const tracks = trackId
    ? [trackId]
    : qc
        .getQueryCache()
        .getAll()
        .filter((query) => query.queryKey[0] === studioKeys.all[0] && query.queryKey[1] === 'track')
        .map((query) => (typeof query.queryKey[2] === 'string' ? query.queryKey[2] : null))
        .filter((value): value is string => value !== null);
  for (const candidateTrack of tracks) {
    const listed = qc
      .getQueryData<GenerationList>(listKey(candidateTrack))
      ?.pages.flatMap((page) => page.items)
      .find((generation) => generation.id === id);
    if (listed) return listed;
  }
  return undefined;
}

export function isActiveGeneration(generation: Pick<SunoGeneration, 'status'>): boolean {
  return isActiveStatus(generation.status);
}

export function sunoAccountQueryOptions(enabled = true) {
  return {
    queryKey: sunoKeys.account(),
    queryFn: async (): Promise<SunoAccount | null> => {
      const { data, error, response } = (await apiClient.GET('/v1/integrations/suno/account')) as {
        data?: SunoAccount;
        error?: unknown;
        response: Response;
      };
      if (error) {
        if (response.status === 404 && (error as { error?: string }).error === 'not_found')
          return null;
        throwApiError(error, 'Could not load Suno account', response.status, response.headers);
      }
      if (!data)
        throwApiError(error, 'Could not load Suno account', response.status, response.headers);
      return data;
    },
    enabled,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    retry: (count: number, error: unknown) => !isNoRetryError(error) && count < 1,
  };
}

export type SunoGenerationState =
  | 'loading'
  | 'off'
  | 'not_connected'
  | 'reauth'
  | 'not_allowed'
  | 'plan_not_allowed'
  | 'ready'
  | 'error';

export function hasApiErrorCode(error: unknown, code: string): boolean {
  return error instanceof ApiRequestError && error.error === code;
}

/** The error that put a Suno status panel in 'error': the connection's first, then the account's. */
export function sunoStatusError(connection: SunoStatusQuery, account: SunoStatusQuery): unknown {
  if (connection.isError) return connection.error;
  return account.isError ? account.error : null;
}

/** Refetches every failed status query (connection and/or account), together. */
export async function retrySunoStatus(
  connection: SunoStatusQuery,
  account: SunoStatusQuery,
): Promise<void> {
  await Promise.all([
    connection.isError ? connection.refetch() : undefined,
    account.isError ? account.refetch() : undefined,
  ]);
}

export function sunoGenerationState(
  link: SunoState,
  connection: SunoConnection | null | undefined,
  account: { data?: SunoAccount | null; error: unknown; isPending: boolean },
): SunoGenerationState {
  if (link === 'loading') return 'loading';
  if (link === 'off') return 'off';
  if (link === 'error') return 'error';
  if (account.isPending) return 'loading';
  if (account.data === null) return 'off';
  if (link === 'not_connected' || connection?.connected === false) return 'not_connected';
  if (link === 'reauth' || hasApiErrorCode(account.error, 'suno_reauth_required')) return 'reauth';
  if (hasApiErrorCode(account.error, 'suno_not_connected')) return 'not_connected';
  if (account.error || account.data === undefined) return 'error';
  if (!connection?.can_generate) return 'not_allowed';
  if (!account.data.can.generate_custom) return 'plan_not_allowed';
  return 'ready';
}

export function sunoGenerationAccountEnabled(link: SunoState): boolean {
  return link !== 'off' && link !== 'loading';
}

export function sunoGenerationsInfiniteQueryOptions(trackId: string, qc?: QueryClient) {
  return {
    queryKey: listKey(trackId),
    enabled: Boolean(trackId),
    initialPageParam: null as string | null,
    gcTime: 30 * 60_000,
    staleTime: 0,
    retry: (count: number, error: unknown) => !isNoRetryError(error) && count < 2,
    queryFn: async ({ pageParam }: { pageParam: string | null }): Promise<GenerationPage> => {
      const { data, error, response } = await apiClient.GET(
        '/v1/studio/tracks/{track_id}/suno-generations',
        {
          params: { path: { track_id: trackId }, query: { limit: 20, cursor: pageParam } },
        },
      );
      if (error)
        throwApiError(error, 'Could not load Suno generations', response.status, response.headers);
      return {
        ...data,
        items: data.items.map((generation) =>
          qc ? upsertGenerationFromRest(qc, generation) : generation,
        ),
      };
    },
    getNextPageParam: (page: GenerationPage) => page.next_cursor ?? undefined,
    refetchInterval: (query: { state: { data?: GenerationList } }): number | false =>
      query.state.data?.pages.some((page) => page.items.some(isActiveGeneration)) ? 15_000 : false,
    refetchIntervalInBackground: false,
  };
}

export function sunoGenerationQueryOptions(qc: QueryClient, id: string) {
  return {
    queryKey: studioKeys.sunoGeneration(id),
    enabled: Boolean(id),
    gcTime: 30 * 60_000,
    staleTime: 0,
    retry: (count: number, error: unknown) => !isNoRetryError(error) && count < 2,
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET(
        '/v1/studio/suno-generations/{generation_id}',
        { params: { path: { generation_id: id } } },
      );
      if (error)
        throwApiError(error, 'Could not load Suno generation', response.status, response.headers);
      return upsertGenerationFromRest(qc, data);
    },
    refetchInterval: (): number | false => {
      const current = qc.getQueryData<SunoGeneration>(studioKeys.sunoGeneration(id));
      return current && isActiveGeneration(current) ? 15_000 : false;
    },
    refetchIntervalInBackground: false,
  };
}

export function upsertGenerationFromRest(
  qc: QueryClient,
  incoming: SunoGeneration,
): SunoGeneration {
  const prior = cachedGeneration(qc, incoming.id, incoming.track_id);
  const completedTransition = Boolean(
    prior && isActiveStatus(prior.status) && isTerminalStatus(incoming.status),
  );
  qc.setQueryData(studioKeys.sunoGeneration(incoming.id), incoming);
  qc.setQueryData<GenerationList>(listKey(incoming.track_id), (old) =>
    mergeGenerationIntoList(old, incoming, false),
  );
  if (completedTransition) notifySunoGenerationFinished(incoming);
  return incoming;
}

export function upsertGenerationFromEvent(
  qc: QueryClient,
  payload: SunoGenerationUpdatedPayload,
): 'applied' | 'stale' | 'unknown' {
  const seen = frameRevisions.get(payload.generation_id) ?? 0;
  if (payload.revision <= seen) return 'stale';
  frameRevisions.set(payload.generation_id, payload.revision);
  const detailKey = studioKeys.sunoGeneration(payload.generation_id);
  const generationsKey = listKey(payload.track_id);
  const prior = cachedGeneration(qc, payload.generation_id, payload.track_id);
  const songStatuses = new Map(payload.songs.map((song) => [song.id, song.status]));
  const applyPatch = (generation: SunoGeneration): SunoGeneration => ({
    ...generation,
    status: payload.status,
    error_code: payload.error_code,
    songs: generation.songs.map((song) => {
      const status = songStatuses.get(song.id);
      return status ? { ...song, status } : song;
    }),
  });
  const detail = qc.getQueryData<SunoGeneration>(detailKey);
  if (detail) qc.setQueryData(detailKey, applyPatch(detail));
  const list = qc.getQueryData<GenerationList>(generationsKey);
  if (list) {
    qc.setQueryData<GenerationList>(generationsKey, (old) =>
      patchGenerationInList(old, payload.generation_id, applyPatch),
    );
  }
  if (!detail && !prior) {
    void qc.invalidateQueries({ queryKey: generationsKey });
    if (isTerminalStatus(payload.status)) {
      notifySunoGenerationFinished({
        id: payload.generation_id,
        track_id: payload.track_id,
        status: payload.status,
        error_code: payload.error_code,
        detail: null,
        songs: payload.songs,
      });
    }
    return 'unknown';
  }
  void qc.invalidateQueries({ queryKey: detailKey, exact: true });
  void qc.invalidateQueries({ queryKey: generationsKey });
  if (isTerminalStatus(payload.status)) {
    const base = prior ?? detail;
    notifySunoGenerationFinished({
      ...(base
        ? applyPatch(base)
        : { id: payload.generation_id, track_id: payload.track_id, detail: null }),
      status: payload.status,
      error_code: payload.error_code,
      songs: payload.songs,
    });
  }
  return 'applied';
}

export function refetchActiveSunoGenerations(qc: QueryClient): Promise<void> {
  const active = new Map<string, string>();
  for (const query of qc.getQueryCache().getAll()) {
    if (query.queryKey[0] !== studioKeys.all[0]) continue;
    if (query.queryKey[1] === 'suno-generation' && typeof query.queryKey[2] === 'string') {
      const generation = query.state.data as SunoGeneration | undefined;
      if (generation && isActiveGeneration(generation))
        active.set(generation.id, generation.track_id);
    }
    if (
      query.queryKey[1] === 'track' &&
      typeof query.queryKey[2] === 'string' &&
      query.queryKey[3] === 'suno-generations'
    ) {
      const generations = query.state.data as GenerationList | undefined;
      for (const generation of generations?.pages.flatMap((page) => page.items) ?? []) {
        if (isActiveGeneration(generation)) active.set(generation.id, generation.track_id);
      }
    }
  }
  return Promise.all(
    [...active.keys()].map(async (id) => {
      try {
        await qc.fetchQuery(sunoGenerationQueryOptions(qc, id));
      } catch {
        // A later panel poll, event, or visibility change can try again.
      }
    }),
  ).then(() => undefined);
}

export function clearSunoGenerationRevisions(): void {
  frameRevisions.clear();
}

function reconcileGenerationList(qc: QueryClient, trackId: string): void {
  if (qc.isMutating({ mutationKey: sunoGenerationMutationKey(trackId) }) > 1) return;
  void qc.invalidateQueries({ queryKey: listKey(trackId), exact: true });
}

export function submitSunoGenerationMutationOptions(qc: QueryClient, trackId: string) {
  return {
    mutationKey: sunoGenerationMutationKey(trackId),
    scope: { id: studioScopes.track(trackId) },
    retry: false,
    mutationFn: async ({ key, body }: { key: string; body: SunoGenerationCreate }) => {
      const { data, error, response } = await apiClient.POST(
        '/v1/studio/tracks/{track_id}/suno-generations',
        {
          params: { path: { track_id: trackId }, header: { 'Idempotency-Key': key } },
          body,
        },
      );
      if (error)
        throwApiError(error, 'Could not generate Suno songs', response.status, response.headers);
      return { status: response.status as 200 | 202, generation: data };
    },
    onSuccess: (result: { status: 200 | 202; generation: SunoGeneration }) => {
      const generation = upsertGenerationFromRest(qc, result.generation);
      qc.setQueryData<GenerationList>(listKey(trackId), (old) =>
        mergeGenerationIntoList(old, generation, true),
      );
      if (result.status === 202) void qc.invalidateQueries({ queryKey: sunoKeys.account() });
    },
    onError: (error: unknown) => noteSunoConnectionError(qc, error),
    onSettled: () => reconcileGenerationList(qc, trackId),
  };
}

export function dismissSunoSongMutationOptions(qc: QueryClient, trackId: string) {
  return {
    mutationKey: sunoGenerationMutationKey(trackId),
    scope: { id: studioScopes.track(trackId) },
    retry: false,
    mutationFn: async (songId: string): Promise<void> => {
      const { error, response } = await apiClient.DELETE('/v1/studio/suno-songs/{song_id}', {
        params: { path: { song_id: songId } },
      });
      if (error)
        throwApiError(error, 'Could not dismiss Suno song', response.status, response.headers);
    },
    onSuccess: (_: void, songId: string) => {
      const removeSong = (generation: SunoGeneration): SunoGeneration | null => {
        const songs = generation.songs.filter((song) => song.id !== songId);
        return songs.length === 0 && !isActiveGeneration(generation)
          ? null
          : { ...generation, songs };
      };
      const old = qc.getQueryData<GenerationList>(listKey(trackId));
      if (old) {
        const found = old.pages
          .flatMap((page) => page.items)
          .find((item) => item.songs.some((song) => song.id === songId));
        if (found) {
          const remaining = removeSong(found);
          if (!remaining)
            qc.removeQueries({ queryKey: studioKeys.sunoGeneration(found.id), exact: true });
          else qc.setQueryData(studioKeys.sunoGeneration(found.id), remaining);
        }
        qc.setQueryData<GenerationList>(listKey(trackId), {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            items: page.items.flatMap((generation) => {
              if (!generation.songs.some((song) => song.id === songId)) return [generation];
              const remaining = removeSong(generation);
              return remaining ? [remaining] : [];
            }),
          })),
        });
      }
      for (const query of qc.getQueryCache().getAll()) {
        if (query.queryKey[0] !== studioKeys.all[0] || query.queryKey[1] !== 'suno-generation')
          continue;
        const generation = query.state.data as SunoGeneration | undefined;
        if (!generation?.songs.some((song) => song.id === songId)) continue;
        const remaining = removeSong(generation);
        if (remaining) qc.setQueryData(query.queryKey, remaining);
        else qc.removeQueries({ queryKey: query.queryKey, exact: true });
      }
    },
    onError: (error: unknown) => noteSunoConnectionError(qc, error),
    onSettled: () => reconcileGenerationList(qc, trackId),
  };
}

function setKeptAudio(qc: QueryClient, trackId: string, songId: string, audioId: string): void {
  const patch = (generation: SunoGeneration): SunoGeneration => ({
    ...generation,
    songs: generation.songs.map((song) =>
      song.id === songId ? { ...song, kept_audio_id: audioId } : song,
    ),
  });
  const list = qc.getQueryData<GenerationList>(listKey(trackId));
  if (list) {
    qc.setQueryData<GenerationList>(listKey(trackId), {
      ...list,
      pages: list.pages.map((page) => ({
        ...page,
        items: page.items.map((generation) =>
          generation.songs.some((song) => song.id === songId) ? patch(generation) : generation,
        ),
      })),
    });
  }
  for (const query of qc.getQueryCache().getAll()) {
    if (query.queryKey[0] !== studioKeys.all[0] || query.queryKey[1] !== 'suno-generation')
      continue;
    const generation = query.state.data as SunoGeneration | undefined;
    if (generation?.track_id === trackId && generation.songs.some((song) => song.id === songId)) {
      qc.setQueryData(query.queryKey, patch(generation));
    }
  }
}

export function keepSunoSongMutationOptions(qc: QueryClient, projectId: string, trackId: string) {
  return {
    mutationKey: studioMutationKeys.trackAudio(trackId),
    scope: { id: studioScopes.track(trackId) },
    retry: false,
    mutationFn: async ({
      songId,
      body,
    }: {
      songId: string;
      body: SunoKeepBody;
    }): Promise<SunoImportResponse> => {
      const { data, error, response } = await apiClient.POST(
        '/v1/studio/suno-songs/{song_id}/keep',
        {
          params: { path: { song_id: songId } },
          body: body as components['schemas']['SunoSongKeepRequest'],
        },
      );
      if (error)
        throwApiError(error, 'Could not keep Suno song', response.status, response.headers);
      return { status: response.status as 200 | 201, result: data };
    },
    onSuccess: (result: SunoImportResponse, variables: { songId: string; body: SunoKeepBody }) => {
      if (result.status !== 201) return;
      applySunoAudioResult(qc, projectId, trackId, result);
      setKeptAudio(qc, trackId, variables.songId, result.result.audio.id);
      void qc.invalidateQueries({ queryKey: sunoKeys.account() });
    },
    onError: (error: unknown) => noteSunoConnectionError(qc, error),
    onSettled: () => {
      if (qc.isMutating({ mutationKey: studioMutationKeys.trackAudio(trackId) }) <= 1) {
        void qc.invalidateQueries({ queryKey: listKey(trackId), exact: true });
      }
    },
  };
}
