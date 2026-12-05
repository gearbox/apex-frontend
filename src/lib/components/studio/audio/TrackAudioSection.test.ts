import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse, delay } from 'msw';
import type { Component } from 'svelte';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { server } from '../../../../mocks/server';
import {
  makeArtist,
  makeCursorPage,
  makePlanVersion,
  makeProjectProfile,
  makeSunoAccount,
  makeSunoConnection,
  makeSunoGeneration,
  makeTrackDetail,
} from '../../../../mocks/factories/studio';
import { captureSunoReturn, clearSunoReturn } from '$lib/integrations/sunoReturn';
import * as m from '$paraglide/messages';

const state = vi.hoisted(() => ({
  setPage: undefined as ((value: { url: URL }) => void) | undefined,
}));
vi.mock('$app/stores', async () => {
  const { writable } = await import('svelte/store');
  const initial = { url: new URL('http://localhost/app/studio/project-a/tracks/track-a') };
  const page = writable(initial);
  state.setPage = (value) => page.set(value);
  return { page };
});

import TrackAudioSection from './TrackAudioSection.svelte';

const path = '/app/studio/project-a/tracks/track-a';
const track = makeTrackDetail({
  id: 'track-a',
  library_project_id: 'project-a',
  current_plan: makePlanVersion({ id: 'plan-a', version_number: 3 }),
  current_plan_version_id: 'plan-a',
});

function captureReturn(source: 'add' | 'generate') {
  const location = {
    pathname: path,
    search: `?suno=${source}`,
    hash: '#suno=connected',
  } as Location;
  const history = { state: null, replaceState: vi.fn() } as unknown as History;
  captureSunoReturn(location, history);
  state.setPage?.({ url: new URL(`http://localhost${path}`) });
}

function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(QueryHarness, {
    props: {
      component: TrackAudioSection as Component<object>,
      componentProps: {
        projectId: 'project-a',
        trackId: 'track-a',
        track,
        userId: 'user-a',
      },
      client,
    },
  });
  return { ...view, client };
}

function mockQueries(options: { delayArtist?: boolean } = {}) {
  server.use(
    http.get(`${BASE}/v1/integrations/suno`, () =>
      HttpResponse.json(
        makeSunoConnection({
          connected: true,
          status: 'active',
          scopes: 'library:read download',
          can_generate: true,
        }),
      ),
    ),
    http.get(`${BASE}/v1/integrations/suno/account`, () =>
      HttpResponse.json(
        makeSunoAccount({
          can: { generate_custom: true, advanced_controls: true, voices: true, download: true },
        }),
      ),
    ),
    http.get(`${BASE}/v1/studio/projects/project-a`, () =>
      HttpResponse.json(
        makeProjectProfile({ library_project_id: 'project-a', artist_id: 'artist-a' }),
      ),
    ),
    http.get(`${BASE}/v1/studio/artists/artist-a`, async () => {
      if (options.delayArtist) await delay(30);
      return HttpResponse.json(makeArtist({ id: 'artist-a', suno_voice_id: 'voice-a' }));
    }),
    http.get(`${BASE}/v1/studio/tracks/track-a/audio`, () =>
      HttpResponse.json(makeCursorPage([], 30, false)),
    ),
    http.get(`${BASE}/v1/studio/tracks/track-a/suno-generations`, () =>
      HttpResponse.json(makeCursorPage([], 20, false)),
    ),
  );
}

afterEach(() => {
  cleanup();
  server.resetHandlers();
  clearSunoReturn();
});

describe('TrackAudioSection', () => {
  it('?suno=generate reopens the Generate tab once', async () => {
    captureReturn('generate');
    mockQueries();
    const { client } = mount();

    const tab = await screen.findByRole('tab', { name: m.studio_audio_source_generate() });
    expect(tab.getAttribute('aria-selected')).toBe('true');
    await waitFor(() => expect(screen.getByLabelText(m.suno_generate_artist_voice())).toBeTruthy());
    expect(screen.getAllByRole('dialog', { name: m.studio_audio_add_title() })).toHaveLength(1);
    client.clear();
  });

  it('?suno=add reopens the Suno tab once', async () => {
    captureReturn('add');
    mockQueries();
    const { client } = mount();

    const tab = await screen.findByRole('tab', { name: m.studio_audio_source_suno() });
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(screen.getAllByRole('dialog', { name: m.studio_audio_add_title() })).toHaveLength(1);
    client.clear();
  });

  it('a ?suno=generate return offers the artist voice once the artist loads', async () => {
    captureReturn('generate');
    mockQueries({ delayArtist: true });
    const { client } = mount();

    expect(await screen.findByText(m.suno_generate_artist_loading())).toBeTruthy();
    expect(screen.queryByLabelText(m.suno_generate_artist_voice())).toBeNull();
    const generate = await screen.findByRole('tab', { name: m.studio_audio_source_generate() });
    expect(generate.getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByLabelText(m.suno_generate_artist_voice())).toBeTruthy();
    client.clear();
  });

  it('the choose voice action opens Generate with the picker open', async () => {
    mockQueries();
    server.use(
      http.get(`${BASE}/v1/studio/tracks/track-a/suno-generations`, () =>
        HttpResponse.json(
          makeCursorPage(
            [
              makeSunoGeneration({
                id: 'generation-voice-gone',
                track_id: 'track-a',
                status: 'failed',
                error_code: 'suno_voice_not_found',
                voice_source: 'artist',
                voice_id: 'voice-a',
              }),
            ],
            20,
            false,
          ),
        ),
      ),
      http.get(`${BASE}/v1/integrations/suno/voices`, () =>
        HttpResponse.json({ items: [], next_cursor: null }),
      ),
    );
    const { client } = mount();

    await screen.findByRole('button', { name: m.suno_generation_action_choose_voice() });
    await screen.findByText(m.suno_generation_error_voice_not_found_artist());
    await (
      await screen.findByRole('button', { name: m.suno_generation_action_choose_voice() })
    ).click();

    expect(await screen.findByRole('dialog', { name: m.studio_audio_add_title() })).toBeTruthy();
    expect(await screen.findByRole('region', { name: m.suno_voice_picker_title() })).toBeTruthy();
    client.clear();
  });

  it('a failed connection is retried from the Generate tab', async () => {
    captureReturn('generate');
    mockQueries();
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
        return HttpResponse.json(
          makeSunoConnection({
            connected: true,
            status: 'active',
            scopes: 'library:read download',
            can_generate: true,
          }),
        );
      }),
    );
    const { client } = mount();
    await screen.findByRole('alert', {}, { timeout: 3000 });
    expect(connectionRequests).toBe(2);

    await fireEvent.click(screen.getByRole('button', { name: m.common_retry() }));
    await screen.findByRole('button', { name: m.suno_generate_submit() });
    expect(connectionRequests).toBe(3);
    client.clear();
  });
});
