import apiClient from '$lib/api/client';
import { ApiRequestError, parseApiError } from '$lib/api/errors';
import type { components } from '$lib/api/types';
import type { QueryClient } from '@tanstack/svelte-query';
import { dropChatStreamsForChat } from '$lib/studio/chat/chatStreams.svelte';

type Artist = components['schemas']['ArtistOut'];
type ArtistCreate = components['schemas']['ArtistCreate'];
type ArtistPatch = components['schemas']['ArtistPatch'];
type MemoryCreate = components['schemas']['MemoryCreate'];
type MemoryPatch = components['schemas']['MemoryPatch'];
type MemoryStatus = components['schemas']['StudioMemoryStatus'];

export const studioKeys = {
  all: ['studio'] as const,
  projects: () => [...studioKeys.all, 'projects'] as const,
  project: (id: string) => [...studioKeys.all, 'project', id] as const,
  tracks: (id: string) => [...studioKeys.project(id), 'tracks'] as const,
  track: (id: string) => [...studioKeys.all, 'track', id] as const,
  audio: (trackId: string) => [...studioKeys.track(trackId), 'audio'] as const,
  audioVersions: (trackId: string) => [...studioKeys.track(trackId), 'audio-version'] as const,
  audioVersion: (trackId: string, audioId: string) =>
    [...studioKeys.audioVersions(trackId), audioId] as const,
  timelinesAll: (trackId: string) => [...studioKeys.track(trackId), 'timelines'] as const,
  timelines: (trackId: string, audioId: string) =>
    [...studioKeys.timelinesAll(trackId), audioId] as const,
  timeline: (trackId: string, timelineId: string) =>
    [...studioKeys.track(trackId), 'timeline', timelineId] as const,
  releases: (trackId: string) => [...studioKeys.track(trackId), 'releases'] as const,
  sunoGenerations: (trackId: string) => [...studioKeys.track(trackId), 'suno-generations'] as const,
  sunoGeneration: (id: string) => [...studioKeys.all, 'suno-generation', id] as const,
  versions: (trackId: string, kind: 'plan' | 'lyrics') =>
    [...studioKeys.track(trackId), 'versions', kind] as const,
  run: (runId: string) => [...studioKeys.all, 'run', runId] as const,
  runs: (trackId: string) => [...studioKeys.track(trackId), 'runs'] as const,
  version: (id: string) => [...studioKeys.all, 'version', id] as const,
  sunoExport: (trackId: string, pair: { plan?: string; lyrics?: string }) =>
    [
      ...studioKeys.track(trackId),
      'suno-export',
      pair.plan ?? 'current',
      pair.lyrics ?? 'current',
    ] as const,
  artists: () => [...studioKeys.all, 'artists'] as const,
  artist: (id: string) => [...studioKeys.all, 'artist', id] as const,
  cast: () => [...studioKeys.all, 'cast'] as const,
  castHolding: (assetRef: string) => [...studioKeys.cast(), 'holding', assetRef] as const,
  castMember: (id: string) => [...studioKeys.all, 'cast-member', id] as const,
  chats: (artistId: string) => [...studioKeys.artist(artistId), 'chats'] as const,
  chat: (chatId: string) => [...studioKeys.all, 'chat', chatId] as const,
  chatMessages: (chatId: string) => [...studioKeys.chat(chatId), 'messages'] as const,
  chatMessage: (messageId: string) => [...studioKeys.all, 'chat-message', messageId] as const,
  memoryDraft: (id: string) => [...studioKeys.all, 'memory-draft', id] as const,
  memories: (id: string, status: MemoryStatus) =>
    [...studioKeys.artist(id), 'memories', status] as const,
};
export const studioScopes = {
  project: (id: string) => `studio.project.${id}`,
  tracks: (projectId: string) => `studio.tracks.${projectId}`,
  track: (trackId: string) => `studio.track.${trackId}`,
  artist: (artistId: string) => `studio.artist.${artistId}`,
  castList: () => 'studio.cast-list',
  castMember: (id: string) => `studio.cast.${id}`,
  chat: (chatId: string) => `studio.chat.${chatId}`,
  artistChats: (artistId: string) => `studio.artist-chats.${artistId}`,
};
export function artistsQueryOptions() {
  return {
    queryKey: studioKeys.artists(),
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET('/v1/studio/artists', {
        params: { query: { limit: 50 } },
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      if (data.has_more)
        throw new ApiRequestError({
          error: 'invalid_pagination',
          message: 'Artists list exceeds the expected limit.',
          status_code: 0,
        });
      return data;
    },
  };
}
export function artistQueryOptions(id: string) {
  return {
    queryKey: studioKeys.artist(id),
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET('/v1/studio/artists/{artist_id}', {
        params: { path: { artist_id: id } },
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
  };
}
export function createArtistMutationOptions(qc: QueryClient) {
  return {
    mutationFn: async (body: ArtistCreate) => {
      const { data, error, response } = await apiClient.POST('/v1/studio/artists', { body });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: studioKeys.artists() });
    },
  };
}
export function updateArtistMutationOptions(qc: QueryClient, artistId: string) {
  return {
    scope: { id: studioScopes.artist(artistId) },
    mutationFn: async (patch: ArtistPatch) => {
      const { data, error, response } = await apiClient.PATCH('/v1/studio/artists/{artist_id}', {
        params: { path: { artist_id: artistId } },
        body: patch,
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    onSuccess: (data: Artist) => {
      qc.setQueryData(studioKeys.artist(artistId), data);
      void qc.invalidateQueries({ queryKey: studioKeys.artists() });
    },
  };
}
/** Runs an artist PATCH through the mutation cache, bound to `artistId` (scope and cache effects included). */
export function runArtistUpdate(
  qc: QueryClient,
  artistId: string,
  patch: ArtistPatch,
): Promise<Artist> {
  return qc.getMutationCache().build(qc, updateArtistMutationOptions(qc, artistId)).execute(patch);
}
export function deleteArtistMutationOptions(qc: QueryClient) {
  return {
    mutationFn: async (id: string) => {
      const { error, response } = await apiClient.DELETE('/v1/studio/artists/{artist_id}', {
        params: { path: { artist_id: id } },
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
    },
    onSuccess: (_: void, id: string) => {
      const chatIds = new Set<string>();
      for (const query of qc.getQueryCache().findAll({ queryKey: studioKeys.all })) {
        if (
          query.queryKey[1] === 'chat' &&
          query.queryKey.length === 3 &&
          query.state.data !== undefined
        ) {
          const chat = query.state.data as { id?: unknown; artist_id?: unknown } | undefined;
          if (chat?.artist_id === id && typeof chat.id === 'string') chatIds.add(chat.id);
        }
        if (
          query.queryKey[1] === 'artist' &&
          query.queryKey[2] === id &&
          query.queryKey[3] === 'chats'
        ) {
          const page = query.state.data as
            { pages?: Array<{ items?: Array<{ id?: unknown }> }> } | undefined;
          for (const item of page?.pages?.flatMap((entry) => entry.items ?? []) ?? []) {
            if (typeof item.id === 'string') chatIds.add(item.id);
          }
        }
      }
      qc.removeQueries({ queryKey: studioKeys.artist(id) });
      qc.removeQueries({ queryKey: [...studioKeys.artist(id), 'memories'] });
      qc.removeQueries({ queryKey: studioKeys.chats(id) });
      for (const chatId of chatIds) {
        qc.removeQueries({ queryKey: studioKeys.chat(chatId) });
        qc.removeQueries({ queryKey: studioKeys.chatMessages(chatId) });
      }
      qc.removeQueries({
        predicate: (query) => {
          if (query.queryKey[0] !== studioKeys.all[0] || query.queryKey[1] !== 'chat-message')
            return false;
          const message = query.state.data as { chat_id?: unknown } | undefined;
          return typeof message?.chat_id === 'string' && chatIds.has(message.chat_id);
        },
      });
      for (const chatId of chatIds) dropChatStreamsForChat(chatId);
      void qc.invalidateQueries({ queryKey: studioKeys.artists() });
    },
  };
}
export function memoriesInfiniteQueryOptions(id: string, status: MemoryStatus) {
  return {
    queryKey: studioKeys.memories(id, status),
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }: { pageParam: string | null }) => {
      const { data, error, response } = await apiClient.GET(
        '/v1/studio/artists/{artist_id}/memories',
        { params: { path: { artist_id: id }, query: { status, limit: 30, cursor: pageParam } } },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    getNextPageParam: (
      page: components['schemas']['CursorPage_src.api.schemas.studio.MemoryOut_'],
    ) => page.next_cursor ?? undefined,
  };
}
export function memoryQueryOptions(id: string) {
  return {
    queryKey: [...studioKeys.all, 'memory', id] as const,
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET('/v1/studio/memories/{memory_id}', {
        params: { path: { memory_id: id } },
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    staleTime: 60_000,
  };
}
function invalidateMemories(qc: QueryClient, id: string) {
  void qc.invalidateQueries({ queryKey: studioKeys.memories(id, 'active') });
  void qc.invalidateQueries({ queryKey: studioKeys.memories(id, 'archived') });
}
export function createMemoryMutationOptions(qc: QueryClient) {
  return {
    mutationFn: async ({ artistId, body }: { artistId: string; body: MemoryCreate }) => {
      const { data, error, response } = await apiClient.POST(
        '/v1/studio/artists/{artist_id}/memories',
        { params: { path: { artist_id: artistId } }, body },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    onSuccess: (_: unknown, { artistId }: { artistId: string }) => {
      void qc.invalidateQueries({ queryKey: studioKeys.memories(artistId, 'active') });
    },
  };
}
export function updateMemoryMutationOptions(qc: QueryClient) {
  return {
    mutationFn: async ({ id, patch }: { id: string; artistId: string; patch: MemoryPatch }) => {
      const { data, error, response } = await apiClient.PATCH('/v1/studio/memories/{memory_id}', {
        params: { path: { memory_id: id } },
        body: patch,
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    onSuccess: (_: unknown, { artistId }: { artistId: string }) => invalidateMemories(qc, artistId),
  };
}
export function deleteMemoryMutationOptions(qc: QueryClient) {
  return {
    mutationFn: async ({ id }: { id: string; artistId: string }) => {
      const { error, response } = await apiClient.DELETE('/v1/studio/memories/{memory_id}', {
        params: { path: { memory_id: id } },
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
    },
    onSuccess: (_: void, { artistId }: { artistId: string }) => invalidateMemories(qc, artistId),
  };
}
