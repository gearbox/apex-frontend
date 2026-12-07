import { http, HttpResponse } from 'msw';
import type { components } from '$lib/api/types';
import type { SunoConnection, SunoSongPage } from '$lib/queries/sunoLink';
import { makeSunoAccount, makeSunoConnection, makeSunoSong } from '../factories/studio';
import { MOCK_BASE_URL as BASE } from '../config';

type Connection = SunoConnection;
let connection: Connection | null = null;
let enabled = true;
let accountMissing = false;
let denyGenerateAuthorize = false;
let voicesOnPlan = true;
let voicesFailure: string | null = null;
const ownVoices: components['schemas']['SunoVoiceOut'][] = Array.from(
  { length: 23 },
  (_, index) => ({
    id: `voice-${index + 1}`,
    name: `Voice ${index + 1}`,
    image_url: index % 6 === 0 ? null : `https://images.example.test/voice-${index + 1}.jpg`,
    is_owned: true,
  }),
);
const lovedVoices: components['schemas']['SunoVoiceOut'][] = [
  { id: 'loved-1', name: 'Beloved Voice', image_url: null, is_owned: false },
  { id: 'loved-2', name: 'Soft Echo', image_url: null, is_owned: true },
  { id: 'bad id!', name: 'Unusable Voice', image_url: null, is_owned: false },
];
export function resetSunoMockStore(): void {
  enabled = true;
  connection = null;
  accountMissing = false;
  denyGenerateAuthorize = false;
  voicesOnPlan = true;
  voicesFailure = null;
}
export function setSunoMockState(value: Connection | null, available = true): void {
  connection = value;
  enabled = available;
}
export function setSunoAccountMissing(value = true): void {
  accountMissing = value;
}
export function setSunoGenerateAuthorizationDenied(value = true): void {
  denyGenerateAuthorize = value;
}
export function setVoicesOnPlan(value: boolean): void {
  voicesOnPlan = value;
}
export function setVoicesFailure(code: string | null): void {
  voicesFailure = code;
}
const disconnected = makeSunoConnection();
function notFound() {
  return HttpResponse.json(
    { error: 'not_found', message: 'Not found', status_code: 404 },
    { status: 404 },
  );
}
const songs: components['schemas']['SunoSongOut'][] = Array.from({ length: 25 }, (_, index) =>
  makeSunoSong({
    id:
      index === 0
        ? 'credit-processing-song'
        : index === 1
          ? 'nolyrics-song'
          : index === 2
            ? 'song-1'
            : index === 3
              ? 'song-2'
              : index === 4
                ? 'max-mode-song'
                : `song-${index + 1}`,
    title: `Suno song ${index + 1}`,
    duration_ms: index === 2 ? null : 180000,
    created_at: new Date(Date.UTC(2026, 0, 25 - index)).toISOString(),
    has_lyrics: index !== 1 && index !== 3,
    image_url: null,
  }),
);
export const integrationHandlers = [
  http.get(`${BASE}/v1/integrations/suno`, () =>
    enabled ? HttpResponse.json(connection ?? disconnected) : notFound(),
  ),
  http.get(`${BASE}/v1/integrations/suno/account`, () => {
    if (!enabled || accountMissing) return notFound();
    if (!connection?.connected) {
      const code =
        connection?.status === 'reauth_required' ? 'suno_reauth_required' : 'suno_not_connected';
      return HttpResponse.json(
        { error: code, message: 'Suno is not connected', status_code: 409 },
        { status: 409 },
      );
    }
    return HttpResponse.json(
      makeSunoAccount({
        can: {
          generate_custom: connection.can_generate,
          advanced_controls: true,
          voices: voicesOnPlan,
          download: true,
        },
      }),
    );
  }),
  http.delete(`${BASE}/v1/integrations/suno`, () => {
    if (!enabled) return notFound();
    connection = null;
    return new HttpResponse(null, { status: 204 });
  }),
  http.get(`${BASE}/v1/integrations/suno/voices`, ({ request }) => {
    if (!enabled || accountMissing) return notFound();
    if (!connection?.connected) {
      const code =
        connection?.status === 'reauth_required' ? 'suno_reauth_required' : 'suno_not_connected';
      return HttpResponse.json(
        { error: code, message: 'Suno is not connected', status_code: 409 },
        { status: 409 },
      );
    }
    if (voicesFailure) {
      const status =
        voicesFailure === 'suno_access_not_enabled'
          ? 403
          : voicesFailure === 'suno_unavailable'
            ? 503
            : voicesFailure === 'suno_rate_limited'
              ? 429
              : 409;
      return HttpResponse.json(
        { error: voicesFailure, message: 'Could not load voices', status_code: status },
        { status },
      );
    }
    const url = new URL(request.url);
    const collection = url.searchParams.get('collection') ?? 'own';
    const all = collection === 'loved' ? lovedVoices : ownVoices;
    const cursor = url.searchParams.get('cursor');
    const start = cursor === `${collection}:20` ? 20 : cursor === null ? 0 : -1;
    if (start < 0 || (start > 0 && start >= all.length)) {
      return HttpResponse.json(
        { error: 'invalid_cursor', message: 'Invalid cursor', status_code: 400 },
        { status: 400 },
      );
    }
    const query = url.searchParams.get('query');
    const filtered = query
      ? all.filter(
          (voice) =>
            voice.id === query ||
            voice.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
        )
      : all;
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') ?? 20)));
    const items = filtered.slice(start, start + limit);
    const nextStart = start + limit;
    return HttpResponse.json({
      items,
      next_cursor: nextStart < filtered.length ? `${collection}:20` : null,
    });
  }),
  http.post(`${BASE}/v1/integrations/suno/authorize`, async ({ request }) => {
    if (!enabled) return notFound();
    const body = (await request.json()) as { return_to?: string; generate?: boolean };
    const canGenerate = body.generate === true && !denyGenerateAuthorize;
    connection = {
      connected: true,
      status: 'active',
      scopes: 'library:read download',
      connected_at: new Date().toISOString(),
      can_generate: canGenerate,
    };
    const marker =
      denyGenerateAuthorize && body.generate
        ? '#suno=connected&suno_generate=denied'
        : '#suno=connected';
    return HttpResponse.json({
      authorization_url: `${window.location.origin}${body.return_to ?? '/app/studio/integrations'}${marker}`,
    });
  }),
  http.get(`${BASE}/v1/integrations/suno/songs`, ({ request }) => {
    if (!enabled) return notFound();
    if (!connection)
      return HttpResponse.json(
        { error: 'suno_not_connected', message: 'Not connected', status_code: 409 },
        { status: 409 },
      );
    const cursor = new URL(request.url).searchParams.get('cursor');
    if (cursor === 'stale')
      return HttpResponse.json(
        { error: 'invalid_cursor', message: 'Invalid cursor', status_code: 400 },
        { status: 400 },
      );
    const start = cursor === 'page-2' ? 20 : 0;
    const page: SunoSongPage = {
      items: songs.slice(start, start + 20),
      next_cursor: start === 0 ? 'page-2' : null,
    };
    return HttpResponse.json(page);
  }),
  http.get(`${BASE}/v1/integrations/suno/songs/:song_id`, ({ params }) => {
    if (!enabled) return notFound();
    if (!connection?.connected) {
      const code =
        connection?.status === 'reauth_required' ? 'suno_reauth_required' : 'suno_not_connected';
      return HttpResponse.json(
        { error: code, message: 'Suno is not connected', status_code: 409 },
        { status: 409 },
      );
    }
    const songId = String(params.song_id);
    if (songId === 'generating-song')
      return HttpResponse.json(
        {
          error: 'suno_song_not_ready',
          message: 'The song is still generating.',
          status_code: 409,
        },
        { status: 409 },
      );
    if (songId === 'song-1')
      return HttpResponse.json(
        {
          id: songId,
          title: 'Suno song 3',
          duration_ms: 180000,
          created_at: new Date().toISOString(),
          image_url: null,
          has_lyrics: true,
          style: 'dream pop, warm synths',
          exclude: 'harsh noise',
          lyrics: '[Verse]\nA line from Suno',
          options: { model: 'v6-wild', weirdness: 0.63, style_influence: 0.86, variety: 1 },
          max_mode: false,
        } satisfies components['schemas']['SunoSongDetailOut'],
        { headers: { 'Cache-Control': 'no-store' } },
      );
    if (songId === 'song-2')
      return HttpResponse.json(
        {
          id: songId,
          title: 'Suno song 4',
          duration_ms: 180000,
          created_at: new Date().toISOString(),
          image_url: null,
          has_lyrics: false,
          style: 'ambient',
          exclude: '',
          lyrics: '',
          options: null,
          max_mode: false,
        } satisfies components['schemas']['SunoSongDetailOut'],
        { headers: { 'Cache-Control': 'no-store' } },
      );
    if (songId === 'max-mode-song')
      return HttpResponse.json(
        {
          id: songId,
          title: 'L'.repeat(230),
          duration_ms: 180000,
          created_at: new Date().toISOString(),
          image_url: null,
          has_lyrics: true,
          style: 'cinematic',
          exclude: '',
          lyrics: '[Verse]\nA long mode line',
          options: null,
          max_mode: true,
        } satisfies components['schemas']['SunoSongDetailOut'],
        { headers: { 'Cache-Control': 'no-store' } },
      );
    return HttpResponse.json(
      { error: 'suno_song_not_found', message: 'Song not found.', status_code: 404 },
      { status: 404 },
    );
  }),
];
