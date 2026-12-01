import { describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../mocks/config';
import { ApiRequestError } from '$lib/api/errors';
import { makeTrackAudio } from '../../mocks/factories/studio';
import { studioKeys, studioScopes } from './studio';
import {
  sunoKeys,
  sunoState,
  sunoConnectionQueryOptions,
  startSunoConnect,
  importSunoSongMutationOptions,
  noteSunoConnectionError,
} from './sunoLink';

describe('Suno link queries', () => {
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
    await startSunoConnect('/app/studio/integrations', navigate);
    expect(body).toEqual({ return_to: '/app/studio/integrations' });
    expect(credentials).toBe('include');
    expect(navigate).toHaveBeenCalledWith('https://suno.example/authorize');
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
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
  it('connection errors refresh the connection and remove songs', () => {
    const qc = new QueryClient();
    qc.setQueryData(sunoKeys.songs(), { pages: [] });
    const invalidate = vi.spyOn(qc, 'invalidateQueries');
    noteSunoConnectionError(
      qc,
      new ApiRequestError({ error: 'suno_reauth_required', message: '', status_code: 409 }),
    );
    expect(qc.getQueryData(sunoKeys.songs())).toBeUndefined();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: sunoKeys.connection() });
    qc.clear();
  });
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
});
