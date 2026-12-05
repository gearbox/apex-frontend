import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../mocks/config';
import { makeSunoAccount, makeSunoConnection } from '../../mocks/factories/studio';
import {
  setSunoMockState,
  setVoicesFailure,
  setVoicesOnPlan,
} from '../../mocks/handlers/integrations';
import { ApiRequestError } from '$lib/api/errors';
import { sunoKeys, noteSunoConnectionError } from './sunoLink';
import {
  isUsableSunoVoiceId,
  normalizeVoiceSearch,
  sunoVoiceQueryOptions,
  sunoVoicesInfiniteQueryOptions,
  sunoVoicesState,
} from './sunoVoices';

const voice = (id: string, name = id) => ({ id, name, image_url: null, is_owned: true });
const ok = (items: ReturnType<typeof voice>[], next_cursor: string | null = null) =>
  HttpResponse.json({ items, next_cursor });

afterEach(() => server.resetHandlers());

describe('Suno voices queries', () => {
  it('validates ids and trims search to 200 Unicode code points', () => {
    expect(isUsableSunoVoiceId('voice-Abc-123')).toBe(true);
    expect(isUsableSunoVoiceId('bad id!')).toBe(false);
    expect(isUsableSunoVoiceId('x'.repeat(65))).toBe(false);
    expect(normalizeVoiceSearch('  Nightglass  ')).toBe('Nightglass');
    expect(normalizeVoiceSearch('😀'.repeat(201))).toBe('😀'.repeat(200));
  });

  it('sends collection, limit, cursor and only a normalized non-empty query, then seeds each voice', async () => {
    const requested: URL[] = [];
    server.use(
      http.get(`${BASE}/v1/integrations/suno/voices`, ({ request }) => {
        const url = new URL(request.url);
        requested.push(url);
        return url.searchParams.has('cursor')
          ? ok([voice('voice-21')])
          : ok([voice('voice-1'), voice('voice-2')], 'next-voices');
      }),
    );
    const qc = new QueryClient();
    const options = sunoVoicesInfiniteQueryOptions(qc, {
      collection: 'own',
      query: '  Nightglass  ',
    });
    const first = await options.queryFn({ pageParam: null });
    const second = await options.queryFn({ pageParam: first.next_cursor });
    expect(requested[0]?.searchParams.get('collection')).toBe('own');
    expect(requested[0]?.searchParams.get('limit')).toBe('20');
    expect(requested[0]?.searchParams.has('cursor')).toBe(false);
    expect(requested[0]?.searchParams.get('query')).toBe('Nightglass');
    expect(requested[1]?.searchParams.get('cursor')).toBe('next-voices');
    expect(qc.getQueryData(sunoKeys.voice('voice-1'))).toEqual(voice('voice-1'));
    expect(second.items).toEqual([voice('voice-21')]);
    qc.clear();
  });

  it('omits empty search and resets an invalid next-page cursor', async () => {
    const qc = new QueryClient();
    const reset = vi.spyOn(qc, 'resetQueries').mockResolvedValue(undefined);
    const requested: { value: URL | null } = { value: null };
    server.use(
      http.get(`${BASE}/v1/integrations/suno/voices`, ({ request }) => {
        requested.value = new URL(request.url);
        return HttpResponse.json(
          { error: 'invalid_cursor', message: 'Invalid cursor', status_code: 400 },
          { status: 400 },
        );
      }),
    );
    const options = sunoVoicesInfiniteQueryOptions(qc, { collection: 'loved', query: ' ' });
    await expect(options.queryFn({ pageParam: 'stale' })).rejects.toMatchObject({
      error: 'invalid_cursor',
    });
    expect(requested.value?.searchParams.has('query')).toBe(false);
    expect(reset).toHaveBeenCalledWith({ queryKey: sunoKeys.voicePage('loved', ''), exact: true });
    qc.clear();
  });

  it('looks up by exact id in own, then loved, and returns null when absent', async () => {
    const collections: string[] = [];
    server.use(
      http.get(`${BASE}/v1/integrations/suno/voices`, ({ request }) => {
        const url = new URL(request.url);
        collections.push(url.searchParams.get('collection') ?? '');
        const query = url.searchParams.get('query') ?? '';
        return url.searchParams.get('collection') === 'own'
          ? ok([voice('some-voice', `name contains ${query}`)])
          : ok(query === 'loved-id' ? [voice('loved-id', 'Loved voice')] : []);
      }),
    );
    const qc = new QueryClient();
    const lovedOptions = sunoVoiceQueryOptions(qc, 'loved-id');
    const loved = await qc.fetchQuery(lovedOptions);
    expect(loved).toEqual(voice('loved-id', 'Loved voice'));
    expect(collections.slice(0, 2)).toEqual(['own', 'loved']);
    expect(qc.getQueryData(sunoKeys.voice('loved-id'))).toEqual(loved);
    const missing = await qc.fetchQuery(sunoVoiceQueryOptions(qc, 'missing'));
    expect(missing).toBeNull();
    expect(sunoVoiceQueryOptions(qc, 'bad id').enabled).toBe(false);
    qc.clear();
  });

  it('stores exact lookup results under the per-id key', async () => {
    server.use(http.get(`${BASE}/v1/integrations/suno/voices`, () => ok([voice('voice-x', 'X')])));
    const qc = new QueryClient();
    await qc.fetchQuery(sunoVoiceQueryOptions(qc, 'voice-x'));
    expect(qc.getQueryData(sunoKeys.voice('voice-x'))).toEqual(voice('voice-x', 'X'));
    qc.clear();
  });

  it('derives voice access independently from generation spending permission', () => {
    const connected = makeSunoConnection({
      connected: true,
      status: 'active',
      can_generate: false,
    });
    const account = makeSunoAccount({
      can: { generate_custom: false, advanced_controls: true, voices: true, download: true },
    });
    const base = { data: account, error: null, isPending: false };
    expect(sunoVoicesState('loading', undefined, { ...base, isPending: true })).toBe('loading');
    expect(sunoVoicesState('off', null, base)).toBe('off');
    expect(sunoVoicesState('not_connected', connected, base)).toBe('not_connected');
    expect(sunoVoicesState('reauth', connected, base)).toBe('reauth');
    expect(sunoVoicesState('active', connected, { ...base, data: null })).toBe('off');
    expect(
      sunoVoicesState('not_connected', { ...connected, connected: false }, { ...base, data: null }),
    ).toBe('off');
    expect(sunoVoicesState('reauth', connected, { ...base, data: null })).toBe('off');
    expect(sunoVoicesState('not_connected', connected, { ...base, isPending: true })).toBe(
      'loading',
    );
    expect(sunoVoicesState('active', connected, base)).toBe('ready');
    expect(
      sunoVoicesState('active', connected, {
        ...base,
        data: makeSunoAccount({
          can: { generate_custom: false, advanced_controls: true, voices: false, download: true },
        }),
      }),
    ).toBe('not_on_plan');
    expect(sunoVoicesState('active', connected, { ...base, error: new Error('offline') })).toBe(
      'error',
    );
  });

  it('mock hooks control voice plan access and endpoint failures', async () => {
    setSunoMockState(makeSunoConnection({ connected: true, status: 'active' }));
    setVoicesOnPlan(false);
    const accountResponse = await fetch(`${BASE}/v1/integrations/suno/account`);
    const account = (await accountResponse.json()) as { can: { voices: boolean } };
    expect(account.can.voices).toBe(false);

    setVoicesFailure('suno_unavailable');
    const voicesResponse = await fetch(
      `${BASE}/v1/integrations/suno/voices?collection=own&limit=20`,
    );
    expect(voicesResponse.status).toBe(503);
    expect(await voicesResponse.json()).toMatchObject({ error: 'suno_unavailable' });
  });

  it('connection errors remove the voice cache', () => {
    const qc = new QueryClient();
    qc.setQueryData(sunoKeys.voice('voice-1'), voice('voice-1'));
    noteSunoConnectionError(
      qc,
      new ApiRequestError({ error: 'suno_reauth_required', message: '', status_code: 409 }),
    );
    expect(qc.getQueryData(sunoKeys.voice('voice-1'))).toBeUndefined();
    qc.clear();
  });
});
