import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../mocks/config';
import { ApiRequestError } from '$lib/api/errors';
import {
  artistQueryOptions,
  artistsQueryOptions,
  createArtistMutationOptions,
  createMemoryMutationOptions,
  deleteArtistMutationOptions,
  deleteMemoryMutationOptions,
  memoriesInfiniteQueryOptions,
  runArtistUpdate,
  studioScopes,
  studioKeys,
  updateArtistMutationOptions,
  updateMemoryMutationOptions,
} from './studio';
import { makeArtist, makeMemory } from '../../mocks/factories/studio';
import { makeChat, makeChatMessage } from '../../mocks/factories/chat';

afterEach(() => vi.restoreAllMocks());

describe('studio query options', () => {
  it('runs an artist update through the mutation cache with the requested artist id', async () => {
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const artist = makeArtist({ id: 'artist_bound_update', name: 'Bound artist' });
    let requestPath = '';
    let requestBody: unknown;
    server.use(
      http.patch(`${BASE}/v1/studio/artists/:artist_id`, async ({ params, request }) => {
        requestPath = String(params.artist_id);
        requestBody = await request.json();
        return HttpResponse.json(artist);
      }),
    );

    const updated = await runArtistUpdate(qc, artist.id, { performer_cast_member_id: null });

    expect(requestPath).toBe(artist.id);
    expect(requestBody).toEqual({ performer_cast_member_id: null });
    expect(updated).toEqual(artist);
    expect(qc.getQueryData(studioKeys.artist(artist.id))).toEqual(artist);
    qc.clear();
  });

  it('creates and paginates artists and memories through the studio mocks', async () => {
    const artists = await artistsQueryOptions().queryFn();
    expect(artists.items).toEqual([]);
    expect(artists.has_more).toBe(false);

    const artist = makeArtist({ id: 'artist_query_test' });
    server.use(
      http.get(`${BASE}/v1/studio/artists`, () =>
        HttpResponse.json({ items: [artist], limit: 50, has_more: false, next_cursor: null }),
      ),
    );
    expect(await artistsQueryOptions().queryFn()).toMatchObject({ items: [artist] });

    server.use(
      http.get(`${BASE}/v1/studio/artists/:artist_id/memories`, ({ request }) => {
        const url = new URL(request.url);
        return HttpResponse.json({
          items: [makeMemory({ artist_id: 'artist_query_test', status: 'archived' })],
          limit: Number(url.searchParams.get('limit')),
          has_more: false,
          next_cursor: null,
        });
      }),
    );
    const options = memoriesInfiniteQueryOptions('artist_query_test', 'archived');
    expect(options.queryKey).toEqual(studioKeys.memories('artist_query_test', 'archived'));
    expect(await options.queryFn({ pageParam: null })).toMatchObject({
      items: [{ status: 'archived' }],
    });
  });

  it('artistsQueryOptions throws when the 50 item page says there are more results', async () => {
    server.use(
      http.get(`${BASE}/v1/studio/artists`, () =>
        HttpResponse.json({ items: [], limit: 50, has_more: true, next_cursor: 'more' }),
      ),
    );

    await expect(artistsQueryOptions().queryFn()).rejects.toMatchObject({
      name: 'ApiRequestError',
      error: 'invalid_pagination',
    });
  });

  it('converts API error envelopes to ApiRequestError with the response status', async () => {
    await expect(artistQueryOptions('missing-artist').queryFn()).rejects.toMatchObject({
      name: 'ApiRequestError',
      error: 'artist_not_found',
      status_code: 404,
    } satisfies Partial<ApiRequestError>);
  });

  it('invalidates or removes exactly the artist mutation keys', async () => {
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    const remove = vi.spyOn(qc, 'removeQueries').mockReturnValue(undefined);
    const set = vi.spyOn(qc, 'setQueryData');
    const artist = makeArtist({ id: 'artist_1' });

    createArtistMutationOptions(qc).onSuccess();
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      studioKeys.artists(),
    ]);
    invalidate.mockClear();

    const updateArtist = updateArtistMutationOptions(qc, artist.id);
    updateArtist.onSuccess(artist);
    expect(set).toHaveBeenCalledWith(studioKeys.artist(artist.id), artist);
    expect(updateArtist.scope.id).toBe(studioScopes.artist(artist.id));
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      studioKeys.artists(),
    ]);
    invalidate.mockClear();

    deleteArtistMutationOptions(qc).onSuccess(undefined, artist.id);
    expect(remove.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      studioKeys.artist(artist.id),
      [...studioKeys.artist(artist.id), 'memories'],
      studioKeys.chats(artist.id),
      undefined,
    ]);
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      studioKeys.artists(),
    ]);
    qc.clear();
  });

  it('delete artist drops its chats and messages from the query cache', async () => {
    const qc = new QueryClient();
    const artist = makeArtist({ id: 'artist_delete_cache' });
    const chat = makeChat({ id: 'chat_artist_delete', artist_id: artist.id });
    const message = makeChatMessage({ id: 'message_artist_delete', chat_id: chat.id });
    const otherChat = makeChat({ id: 'chat_other_artist', artist_id: 'another_artist' });
    const otherMessage = makeChatMessage({ id: 'message_other_artist', chat_id: otherChat.id });
    qc.setQueryData(studioKeys.chats(artist.id), {
      pages: [{ items: [chat], limit: 30, has_more: false, next_cursor: null }],
      pageParams: [null],
    });
    qc.setQueryData(studioKeys.chat(chat.id), chat);
    qc.setQueryData(studioKeys.chatMessages(chat.id), {
      pages: [{ items: [message], limit: 30, has_more: false, next_cursor: null }],
      pageParams: [null],
    });
    qc.setQueryData(studioKeys.chatMessage(message.id), message);
    qc.setQueryData(studioKeys.chat(otherChat.id), otherChat);
    qc.setQueryData(studioKeys.chatMessages(otherChat.id), {
      pages: [{ items: [otherMessage], limit: 30, has_more: false, next_cursor: null }],
      pageParams: [null],
    });
    qc.setQueryData(studioKeys.chatMessage(otherMessage.id), otherMessage);

    deleteArtistMutationOptions(qc).onSuccess(undefined, artist.id);

    expect(qc.getQueryData(studioKeys.chats(artist.id))).toBeUndefined();
    expect(qc.getQueryData(studioKeys.chat(chat.id))).toBeUndefined();
    expect(qc.getQueryData(studioKeys.chatMessages(chat.id))).toBeUndefined();
    expect(qc.getQueryData(studioKeys.chatMessage(message.id))).toBeUndefined();
    expect(qc.getQueryData(studioKeys.chat(otherChat.id))).toEqual(otherChat);
    expect(qc.getQueryData(studioKeys.chatMessages(otherChat.id))).toBeDefined();
    expect(qc.getQueryData(studioKeys.chatMessage(otherMessage.id))).toEqual(otherMessage);
    qc.clear();
  });

  it('invalidates the correct memory status lists for each memory mutation', async () => {
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    const artistId = 'artist_memories';

    createMemoryMutationOptions(qc).onSuccess(undefined, { artistId });
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      studioKeys.memories(artistId, 'active'),
    ]);
    invalidate.mockClear();

    updateMemoryMutationOptions(qc).onSuccess(undefined, { artistId });
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      studioKeys.memories(artistId, 'active'),
      studioKeys.memories(artistId, 'archived'),
    ]);
    invalidate.mockClear();

    deleteMemoryMutationOptions(qc).onSuccess(undefined, { artistId });
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      studioKeys.memories(artistId, 'active'),
      studioKeys.memories(artistId, 'archived'),
    ]);
    qc.clear();
  });
});
