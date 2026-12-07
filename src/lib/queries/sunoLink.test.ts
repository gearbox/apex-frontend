import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../mocks/config';
import { ApiRequestError } from '$lib/api/errors';
import { makeSunoImportOut, makeTrackAudio } from '../../mocks/factories/studio';
import {
  resetSunoMockStore,
  setSunoGenerateAuthorizationDenied,
} from '../../mocks/handlers/integrations';
import { studioKeys, studioScopes } from './studio';
import {
  sunoKeys,
  sunoState,
  sunoConnectionQueryOptions,
  startSunoConnect,
  importSunoSongMutationOptions,
  noteSunoConnectionError,
  disconnectSunoMutationOptions,
  readSunoSong,
} from './sunoLink';

afterEach(resetSunoMockStore);

describe('Suno link queries', () => {
  it('reads song text directly without putting it in the query cache', async () => {
    server.use(
      http.get(`${BASE}/v1/integrations/suno/songs/song-1`, () =>
        HttpResponse.json({
          id: 'song-1',
          title: 'A private song',
          duration_ms: 180000,
          created_at: '2026-01-01T00:00:00Z',
          image_url: null,
          has_lyrics: true,
          style: 'private style',
          exclude: '',
          lyrics: 'private lyrics',
          options: null,
          max_mode: false,
        }),
      ),
    );
    const qc = new QueryClient();
    const detail = await readSunoSong('song-1');
    expect(detail.lyrics).toBe('private lyrics');
    expect(qc.getQueryCache().findAll()).toHaveLength(0);
    qc.clear();
  });
  it('authorize sends credentials and only return_to', async () => {
    let body: unknown;
    let credentials: RequestCredentials | undefined;
    server.use(
      http.post(`${BASE}/v1/integrations/suno/authorize`, async ({ request }) => {
        body = await request.json();
        credentials = request.credentials;
        return HttpResponse.json({ authorization_url: 'https://suno.example/authorize' });
      }),
    );
    const navigate = vi.fn();
    const log = vi.spyOn(console, 'log');
    await startSunoConnect('/app/studio/integrations', { navigate });
    expect(body).toEqual({ return_to: '/app/studio/integrations' });
    expect(credentials).toBe('include');
    expect(navigate).toHaveBeenCalledWith('https://suno.example/authorize');
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });
  it('Allow generating explicitly asks to spend Suno credits', async () => {
    let body: unknown;
    server.use(
      http.post(`${BASE}/v1/integrations/suno/authorize`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ authorization_url: 'https://suno.example/authorize' });
      }),
    );
    await startSunoConnect('/app/studio/tracks/t?suno=generate', {
      generate: true,
      navigate: vi.fn(),
    });
    expect(body).toEqual({ return_to: '/app/studio/tracks/t?suno=generate', generate: true });
  });
  it('keeps the Allow generating denial callback on the return URL', async () => {
    setSunoGenerateAuthorizationDenied();
    const navigate = vi.fn();
    await startSunoConnect('/app/studio/tracks/t?suno=generate', { generate: true, navigate });
    expect(navigate).toHaveBeenCalledWith(
      expect.stringContaining(
        '/app/studio/tracks/t?suno=generate#suno=connected&suno_generate=denied',
      ),
    );
  });
  it('404 not_found means feature off', async () => {
    server.use(
      http.get(`${BASE}/v1/integrations/suno`, () =>
        HttpResponse.json(
          { error: 'not_found', message: 'not found', status_code: 404 },
          { status: 404 },
        ),
      ),
    );
    const qc = new QueryClient();
    expect(await qc.fetchQuery(sunoConnectionQueryOptions())).toBeNull();
    qc.clear();
  });
  it('derives every connection state', () => {
    const base = { isPending: false, isLoadingError: false };
    const connected = {
      connected: true,
      status: 'active' as const,
      scopes: null,
      connected_at: null,
      can_generate: false,
    };
    expect(sunoState({ ...base, isPending: true })).toBe('loading');
    expect(sunoState({ ...base, isLoadingError: true })).toBe('error');
    expect(sunoState({ ...base, data: null })).toBe('off');
    expect(sunoState({ ...base, data: { ...connected, connected: false } })).toBe('not_connected');
    expect(sunoState({ ...base, data: { ...connected, status: 'reauth_required' } })).toBe(
      'reauth',
    );
    expect(sunoState({ ...base, data: connected })).toBe('active');
  });
  it.each(['suno_not_connected', 'suno_reauth_required'])(
    'connection errors refresh the connection and remove songs: %s',
    (code) => {
      const qc = new QueryClient();
      qc.setQueryData(sunoKeys.songs(), { pages: [] });
      qc.setQueryData(sunoKeys.voice('voice-1'), { id: 'voice-1' });
      const invalidate = vi.spyOn(qc, 'invalidateQueries');
      noteSunoConnectionError(
        qc,
        new ApiRequestError({ error: code, message: '', status_code: 409 }),
      );
      expect(qc.getQueryData(sunoKeys.songs())).toBeUndefined();
      expect(qc.getQueryData(sunoKeys.voice('voice-1'))).toBeUndefined();
      expect(invalidate).toHaveBeenCalledWith({ queryKey: sunoKeys.connection() });
      qc.clear();
    },
  );
  it('201 prepends while replay leaves cache alone', () => {
    const qc = new QueryClient();
    const old = {
      pages: [
        { items: [makeTrackAudio({ id: 'one' })], limit: 1, has_more: true, next_cursor: 'n' },
        { items: [makeTrackAudio({ id: 'two' })], limit: 1, has_more: false, next_cursor: null },
      ],
      pageParams: [null, 'n'],
    };
    qc.setQueryData(studioKeys.audio('t'), old);
    const options = importSunoSongMutationOptions(qc, 'p', 't');
    const result = {
      audio: makeTrackAudio({ id: 'new' }),
      documents: null,
      timing_status: 'skipped' as const,
      timeline: null,
      timing_counts: null,
      reused_asset: false,
      documents_missing: false,
    };
    const body = { song_id: 's', documents: 'none' as const };
    options.onSuccess({ status: 200, result }, body);
    expect(qc.getQueryData(studioKeys.audio('t'))).toEqual(old);
    options.onSuccess({ status: 201, result }, body);
    const updated = qc.getQueryData<typeof old>(studioKeys.audio('t'))!;
    expect(updated.pages[0].items[0].id).toBe('new');
    expect(updated.pages[1]).toEqual(old.pages[1]);
    expect(options.scope.id).toBe(studioScopes.track('t'));
    qc.clear();
  });
  it('disconnect removes voice cache entries', () => {
    const qc = new QueryClient();
    qc.setQueryData(sunoKeys.voice('voice-1'), { id: 'voice-1' });
    disconnectSunoMutationOptions(qc).onSuccess();
    expect(qc.getQueryData(sunoKeys.voice('voice-1'))).toBeUndefined();
    qc.clear();
  });
  it('201 invalidates held assets and reconciles documents only when imported', () => {
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    const options = importSunoSongMutationOptions(qc, 'p', 't');
    const result = {
      audio: makeTrackAudio(),
      documents: null,
      timing_status: 'skipped' as const,
      timeline: null,
      timing_counts: null,
      reused_asset: true,
      documents_missing: false,
    };
    options.onSuccess({ status: 200, result }, { song_id: 's', documents: 'import' });
    expect(invalidate).not.toHaveBeenCalled();
    options.onSuccess({ status: 201, result }, { song_id: 's', documents: 'none' });
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).not.toContainEqual(
      studioKeys.versions('t', 'plan'),
    );
    invalidate.mockClear();
    options.onSuccess({ status: 201, result }, { song_id: 's', documents: 'import' });
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toContainEqual(
      studioKeys.versions('t', 'plan'),
    );
    qc.clear();
  });
  it('import queues behind an audio rename', async () => {
    const qc = new QueryClient();
    let release!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    let imports = 0;
    server.use(
      http.post(`${BASE}/v1/studio/tracks/t/imports/suno-song`, () => {
        imports++;
        return HttpResponse.json(makeSunoImportOut(), { status: 201 });
      }),
    );
    const rename = qc
      .getMutationCache()
      .build(qc, { scope: { id: studioScopes.track('t') }, mutationFn: () => pending });
    const renamePromise = rename.execute(undefined);
    const importing = qc.getMutationCache().build(qc, importSunoSongMutationOptions(qc, 'p', 't'));
    const importPromise = importing.execute({ song_id: 'song', documents: 'none' });
    await Promise.resolve();
    expect(imports).toBe(0);
    release();
    await renamePromise;
    await importPromise;
    expect(imports).toBe(1);
    qc.clear();
  });
});
