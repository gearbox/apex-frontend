import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import QueryHarness from '../../../tests/QueryHarness.svelte';
import { server } from '../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../mocks/config';
import { makeArtist } from '../../../mocks/factories/studio';
import { clearToasts, toasts } from '$lib/stores/toasts';
import { get } from 'svelte/store';
import * as m from '$paraglide/messages';
import ArtistSunoVoiceSection from './ArtistSunoVoiceSection.svelte';

afterEach(() => {
  cleanup();
  server.resetHandlers();
  clearToasts();
});

function mount(artist = makeArtist({ id: 'artist-a', suno_voice_id: null })) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(QueryHarness, {
    props: {
      component: ArtistSunoVoiceSection as Component<object>,
      componentProps: { artist },
      client,
    },
  });
  return { ...view, client };
}

function setConnected(canUseVoices = true) {
  server.use(
    http.get(`${BASE}/v1/integrations/suno`, () =>
      HttpResponse.json({
        connected: true,
        status: 'active',
        scopes: 'library:read',
        connected_at: null,
        can_generate: false,
      }),
    ),
    http.get(`${BASE}/v1/integrations/suno/account`, () =>
      HttpResponse.json({
        plan_name: 'Basic',
        credits_remaining: 0,
        download_credits_remaining: 0,
        monthly_limit: 0,
        allowed_models: [],
        can: {
          generate_custom: false,
          advanced_controls: false,
          voices: canUseVoices,
          download: false,
        },
      }),
    ),
    http.get(`${BASE}/v1/integrations/suno/voices`, ({ request }) => {
      const query = new URL(request.url).searchParams.get('query');
      const items = [
        { id: 'voice-1', name: 'Nightglass', image_url: null, is_owned: true },
        { id: 'voice-2', name: 'Amber', image_url: null, is_owned: true },
      ].filter((item) => !query || item.id === query || item.name.includes(query));
      return HttpResponse.json({ items, next_cursor: null });
    }),
  );
}

describe('ArtistSunoVoiceSection', () => {
  it('saves only the picked voice field immediately and displays a toast', async () => {
    setConnected();
    const artist = makeArtist({ id: 'artist-a', suno_voice_id: null });
    let patchBody: unknown;
    server.use(
      http.patch(`${BASE}/v1/studio/artists/artist-a`, async ({ request }) => {
        patchBody = await request.json();
        return HttpResponse.json({ ...artist, suno_voice_id: 'voice-2' });
      }),
    );
    const { client } = mount(artist);
    await screen.findByRole('heading', { name: m.artist_suno_voice_heading() });
    await fireEvent.click(
      await screen.findByRole('button', { name: m.artist_suno_voice_choose() }),
    );
    await fireEvent.click(await screen.findByRole('button', { name: /Amber/ }));
    await waitFor(() => expect(patchBody).toEqual({ suno_voice_id: 'voice-2' }));
    await waitFor(() => expect(get(toasts).at(-1)?.message).toBe(m.artist_suno_voice_saved()));
    client.clear();
  });

  it('removes the default voice while disconnected with a null-only PATCH', async () => {
    const artist = makeArtist({ id: 'artist-a', suno_voice_id: 'voice-1' });
    let patchBody: unknown;
    server.use(
      http.get(`${BASE}/v1/integrations/suno`, () =>
        HttpResponse.json({
          connected: false,
          status: null,
          scopes: null,
          connected_at: null,
          can_generate: false,
        }),
      ),
      http.get(`${BASE}/v1/integrations/suno/account`, () =>
        HttpResponse.json(
          { error: 'suno_not_connected', message: 'Not connected', status_code: 409 },
          { status: 409 },
        ),
      ),
      http.patch(`${BASE}/v1/studio/artists/artist-a`, async ({ request }) => {
        patchBody = await request.json();
        return HttpResponse.json({ ...artist, suno_voice_id: null });
      }),
    );
    const { client } = mount(artist);
    await screen.findByRole('link', { name: m.artist_suno_voice_connected_services() });
    expect(screen.getByText(m.artist_suno_voice_connect_hint())).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: m.artist_suno_voice_remove() }));
    await waitFor(() => expect(patchBody).toEqual({ suno_voice_id: null }));
    client.clear();
  });

  it('shows a visible section for voice access without generation credits', async () => {
    setConnected();
    const { client } = mount();
    await screen.findByText(m.artist_suno_voice_none());
    expect(screen.getByRole('button', { name: m.artist_suno_voice_choose() })).toBeTruthy();
    client.clear();
  });

  it('hides the section when Suno is off', async () => {
    server.use(
      http.get(`${BASE}/v1/integrations/suno`, () =>
        HttpResponse.json(
          { error: 'not_found', message: 'Not found', status_code: 404 },
          { status: 404 },
        ),
      ),
      http.get(`${BASE}/v1/integrations/suno/account`, () =>
        HttpResponse.json(
          { error: 'not_found', message: 'Not found', status_code: 404 },
          { status: 404 },
        ),
      ),
    );
    const { client } = mount();
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: m.artist_suno_voice_heading() })).toBeNull(),
    );
    client.clear();
  });

  it('Retry after a failed connection request restores the section', async () => {
    setConnected();
    let connectionRequests = 0;
    server.use(
      http.get(`${BASE}/v1/integrations/suno`, () => {
        connectionRequests += 1;
        if (connectionRequests <= 2) {
          return HttpResponse.json(
            { error: 'suno_unavailable', message: 'Connection lookup failed', status_code: 500 },
            { status: 500 },
          );
        }
        return HttpResponse.json({
          connected: true,
          status: 'active',
          scopes: 'library:read',
          connected_at: null,
          can_generate: false,
        });
      }),
    );
    const { client } = mount();
    await screen.findByRole('alert', {}, { timeout: 3000 });
    expect(connectionRequests).toBe(2);

    await fireEvent.click(screen.getByRole('button', { name: m.common_retry() }));
    await screen.findByRole('button', { name: m.artist_suno_voice_choose() });
    expect(connectionRequests).toBe(3);
    client.clear();
  });

  it('hides the section when generation is off, even when not connected', async () => {
    server.use(
      http.get(`${BASE}/v1/integrations/suno`, () =>
        HttpResponse.json({
          connected: false,
          status: null,
          scopes: null,
          connected_at: null,
          can_generate: false,
        }),
      ),
      http.get(`${BASE}/v1/integrations/suno/account`, () =>
        HttpResponse.json(
          { error: 'not_found', message: 'Not found', status_code: 404 },
          { status: 404 },
        ),
      ),
    );
    const { client } = mount();
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: m.artist_suno_voice_heading() })).toBeNull(),
    );
    client.clear();
  });

  it('late save only toasts', async () => {
    setConnected();
    let patchStarted = false;
    let releasePatch!: (artist: ReturnType<typeof makeArtist>) => void;
    const response = new Promise<ReturnType<typeof makeArtist>>((resolve) => {
      releasePatch = resolve;
    });
    server.use(
      http.patch(`${BASE}/v1/studio/artists/artist-a`, async () => {
        patchStarted = true;
        return HttpResponse.json(await response);
      }),
    );
    const { client, unmount } = mount(makeArtist({ id: 'artist-a', suno_voice_id: null }));
    await fireEvent.click(
      await screen.findByRole('button', { name: m.artist_suno_voice_choose() }),
    );
    await fireEvent.click(await screen.findByRole('button', { name: /Amber/ }));
    await waitFor(() => expect(patchStarted).toBe(true));

    unmount();
    releasePatch(makeArtist({ id: 'artist-a', suno_voice_id: 'voice-2' }));
    await waitFor(() => expect(get(toasts).at(-1)?.message).toBe(m.artist_suno_voice_saved()));
    expect(get(toasts).at(-1)?.type).toBe('success');
    client.clear();
  });
});
