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
export function resetSunoMockStore(): void {
  enabled = true;
  connection = null;
  accountMissing = false;
  denyGenerateAuthorize = false;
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
      index === 0 ? 'credit-processing-song' : index === 1 ? 'nolyrics-song' : `song-${index + 1}`,
    title: `Suno song ${index + 1}`,
    duration_ms: index === 2 ? null : 180000,
    created_at: new Date(Date.UTC(2026, 0, 25 - index)).toISOString(),
    has_lyrics: index !== 1,
    image_url: null,
  }),
);
export const integrationHandlers = [
  http.get(`${BASE}/v1/integrations/suno`, () =>
    enabled ? HttpResponse.json(connection ?? disconnected) : notFound(),
  ),
  http.get(`${BASE}/v1/integrations/suno/account`, () => {
    if (!enabled || !connection?.connected || accountMissing) return notFound();
    return HttpResponse.json(
      makeSunoAccount({
        can: {
          generate_custom: connection.can_generate,
          advanced_controls: true,
          voices: true,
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
];
