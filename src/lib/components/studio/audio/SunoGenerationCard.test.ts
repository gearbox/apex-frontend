import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { makeSunoGeneration, makeSunoSongVersion } from '../../../../mocks/factories/studio';
import { SunoDownloadFlow } from '$lib/studio/sunoDownloadFlow.svelte';
import * as m from '$paraglide/messages';

const mocks = vi.hoisted(() => ({ startSunoConnect: vi.fn().mockResolvedValue(undefined) }));
vi.mock('$lib/queries/sunoLink', () => ({
  startSunoConnect: mocks.startSunoConnect,
  sunoKeys: {
    voice: (id: string) => ['suno', 'voices', 'id', id],
  },
}));
vi.mock('$lib/services/appDirty', () => ({ isAppDirty: () => false }));

import SunoGenerationCard from './SunoGenerationCard.svelte';

function makeGeneration(overrides: Partial<ReturnType<typeof makeSunoGeneration>> = {}) {
  const id = overrides.id ?? 'generation-a';
  return makeSunoGeneration({
    id,
    track_id: 'track-a',
    plan_version_id: null,
    lyrics_version_id: null,
    ...overrides,
  });
}

function mount(
  generation: ReturnType<typeof makeSunoGeneration>,
  onselectkeep = vi.fn(),
  options: { cachedVoice?: { id: string; name: string }; onchoosevoice?: () => void } = {},
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (options.cachedVoice) {
    client.setQueryData(['suno', 'voices', 'id', options.cachedVoice.id], {
      ...options.cachedVoice,
      image_url: null,
      is_owned: true,
    });
  }
  const view = render(QueryHarness, {
    props: {
      component: SunoGenerationCard as Component<object>,
      componentProps: {
        generation,
        projectId: 'project-a',
        trackId: 'track-a',
        downloadFlow: new SunoDownloadFlow(),
        audioVersions: [],
        onselectkeep,
        onkeep: vi.fn(),
        ondismiss: vi.fn().mockResolvedValue(undefined),
        onkept: vi.fn(),
        onchoosevoice: options.onchoosevoice,
        artistProfileHref: '/app/artists/artist-a/profile',
      },
      client,
    },
  });
  return { ...view, client, onselectkeep };
}

afterEach(() => {
  cleanup();
  server.resetHandlers();
  vi.clearAllMocks();
});

describe('SunoGenerationCard', () => {
  it.each([
    ['male', m.suno_generate_male()],
    ['female', m.suno_generate_female()],
  ] as const)('shows the singer gender in the meta for %s', (gender, label) => {
    const { client, container } = mount(
      makeGeneration({ voice_source: 'none', voice_id: null, vocal_gender: gender }),
    );
    expect(container.textContent).toContain(m.suno_generation_voice_none());
    expect(container.textContent).toContain(label);
    client.clear();
  });

  it('shows frozen generation controls in the meta line', () => {
    const { client, container } = mount(
      makeGeneration({
        controls: { weirdness: 0.63, style_influence: 0.86, variety: 1 },
      }),
    );
    expect(container.textContent).toContain(
      `${m.suno_options_weirdness()} 63% · ${m.suno_options_style_influence()} 86% · ${m.suno_options_variety()}: ${m.suno_variety_1()}`,
    );
    client.clear();
  });

  it.each([
    ['queued', m.suno_generation_waiting()],
    ['submitted', m.suno_generation_submitted()],
    ['succeeded', m.suno_generation_ready()],
    ['failed', m.suno_generation_error_timeout()],
  ] as const)('shows the status line for %s', (status, expected) => {
    const { client } = mount(
      makeGeneration({
        status,
        error_code: status === 'failed' ? 'suno_generation_timeout' : null,
      }),
    );
    expect(screen.getByText(expected)).toBeTruthy();
    client.clear();
  });

  it('reconnect action starts a connect flow without asking for generation scope', async () => {
    const { client } = mount(
      makeGeneration({ status: 'failed', error_code: 'suno_not_connected' }),
    );
    await fireEvent.click(
      screen.getByRole('button', { name: m.suno_generation_action_reconnect() }),
    );
    await waitFor(() =>
      expect(mocks.startSunoConnect).toHaveBeenCalledWith(
        '/app/studio/project-a/tracks/track-a?suno=generate',
        { generate: false },
      ),
    );
    client.clear();
  });

  it('allow generating action requests generation scope', async () => {
    const { client } = mount(
      makeGeneration({ status: 'failed', error_code: 'suno_scope_required' }),
    );
    await fireEvent.click(screen.getByRole('button', { name: m.suno_generation_action_allow() }));
    await waitFor(() =>
      expect(mocks.startSunoConnect).toHaveBeenCalledWith(
        '/app/studio/project-a/tracks/track-a?suno=generate',
        { generate: true },
      ),
    );
    client.clear();
  });

  it('a timed-out generation lets its unfinished songs be kept', () => {
    const songs = [
      makeSunoSongVersion({ id: 'song-error', status: 'error' }),
      makeSunoSongVersion({ id: 'song-streaming', status: 'streaming' }),
    ];
    const { client, container } = mount(
      makeGeneration({
        status: 'failed',
        error_code: 'suno_generation_timeout',
        songs,
      }),
    );
    expect(
      Array.from(container.querySelectorAll<HTMLButtonElement>('[data-song-keep-button]')).map(
        (button) => button.disabled,
      ),
    ).toEqual([true, false]);
    client.clear();
  });

  it('a pending song of a failed generation can be kept', () => {
    const pendingSong = makeSunoSongVersion({ id: 'song-pending', status: 'pending' });
    const { client, container } = mount(makeGeneration({ status: 'failed', songs: [pendingSong] }));
    expect(container.querySelector<HTMLButtonElement>('[data-song-keep-button]')?.disabled).toBe(
      false,
    );
    client.clear();
  });

  it('an active generation keeps only complete songs', () => {
    const { client, container } = mount(
      makeGeneration({
        status: 'submitted',
        songs: [
          makeSunoSongVersion({ id: 'song-streaming', status: 'streaming' }),
          makeSunoSongVersion({ id: 'song-complete', status: 'complete' }),
        ],
      }),
    );
    expect(
      Array.from(container.querySelectorAll<HTMLButtonElement>('[data-song-keep-button]')).map(
        (button) => button.disabled,
      ),
    ).toEqual([true, false]);
    client.clear();
  });

  it('Try keeping selects the first keepable song and focuses its Keep', async () => {
    const onselectkeep = vi.fn();
    const errorSong = makeSunoSongVersion({
      id: 'song-error',
      generation_id: 'generation-a',
      position: 0,
      title: 'Errored song',
      status: 'error',
    });
    const streamingSong = makeSunoSongVersion({
      id: 'song-streaming',
      generation_id: 'generation-a',
      position: 1,
      title: 'Streaming song',
      status: 'streaming',
    });
    const { client } = mount(
      makeGeneration({
        status: 'failed',
        error_code: 'suno_generation_timeout',
        songs: [errorSong, streamingSong],
      }),
      onselectkeep,
    );
    await fireEvent.click(screen.getByRole('button', { name: m.suno_generation_action_keep() }));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        document.querySelector('[data-song-id="song-streaming"] [data-song-keep-button]'),
      ),
    );
    expect(onselectkeep).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'generation-a' }),
      streamingSong,
    );
    client.clear();
  });

  it('does not show Try keeping when every song errored', () => {
    const { client } = mount(
      makeGeneration({
        status: 'failed',
        error_code: 'suno_generation_timeout',
        songs: [makeSunoSongVersion({ id: 'song-error', status: 'error' })],
      }),
    );
    expect(screen.queryByRole('button', { name: m.suno_generation_action_keep() })).toBeNull();
    client.clear();
  });

  it.each(['pending', 'streaming', 'complete', 'error'] as const)(
    'renders no audio player for a song with status %s',
    (status) => {
      const song = makeSunoSongVersion({
        id: `song-${status}`,
        status,
        duration_ms: status === 'pending' || status === 'streaming' ? null : 180_000,
      });
      const { client, container } = mount(makeGeneration({ songs: [song] }));

      expect(container.querySelector('audio')).toBeNull();
      expect(screen.queryByRole('button', { name: m.audio_play() })).toBeNull();
      client.clear();
    },
  );

  it('shows Listen on Suno as the first action for a song with a song_url', () => {
    const song = makeSunoSongVersion({
      id: 'song-listen',
      title: 'A quiet morning',
      song_url: 'https://suno.com/song/song-listen',
    });
    const { client, container } = mount(makeGeneration({ songs: [song] }));
    const songRow = container.querySelector('[data-song-id="song-listen"]')!;
    const links = songRow.querySelectorAll<HTMLAnchorElement>(
      'a[href="https://suno.com/song/song-listen"]',
    );
    const listen = songRow.querySelector<HTMLAnchorElement>('[data-song-listen]')!;

    expect(links).toHaveLength(1);
    expect(listen.getAttribute('aria-label')).toBe(
      m.suno_song_listen_label({ title: 'A quiet morning' }),
    );
    expect(listen.textContent).toContain(m.suno_song_listen());
    expect(listen.target).toBe('_blank');
    expect(listen.rel.split(/\s+/u)).toEqual(expect.arrayContaining(['noopener', 'noreferrer']));
    expect(listen.parentElement?.firstElementChild).toBe(listen);
    client.clear();
  });

  it.each([
    ['pending', 'pending'],
    ['failed', 'error'],
  ] as const)('shows no Listen link for a %s song without a song_url', (_label, status) => {
    const song = makeSunoSongVersion({
      id: `song-${status}`,
      status,
      song_url: null,
      duration_ms: null,
    });
    const { client, container } = mount(makeGeneration({ songs: [song] }));

    expect(container.querySelector('[data-song-listen]')).toBeNull();
    expect(screen.queryByRole('link', { name: /Listen to .* on Suno/u })).toBeNull();
    expect(screen.getByRole('button', { name: m.suno_song_dismiss() })).toBeTruthy();
    client.clear();
  });

  it('keeps the Keep and Dismiss actions available when song_url is absent', async () => {
    const song = makeSunoSongVersion({ id: 'song-no-url', song_url: null });
    const onselectkeep = vi.fn();
    const { client } = mount(makeGeneration({ songs: [song] }), onselectkeep);

    await fireEvent.click(screen.getByRole('button', { name: m.suno_song_keep() }));
    expect(onselectkeep).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'generation-a' }),
      song,
    );
    await fireEvent.click(screen.getByRole('button', { name: m.suno_song_dismiss() }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    client.clear();
  });

  it('labels a streaming song as finishing on Suno', () => {
    const song = makeSunoSongVersion({
      id: 'song-finishing',
      status: 'streaming',
      duration_ms: null,
    });
    const { client } = mount(makeGeneration({ songs: [song] }));

    expect(screen.getByText(m.suno_song_finishing())).toBeTruthy();
    client.clear();
  });

  it('shows a cached voice name and makes no voices request from the card', () => {
    let requests = 0;
    server.use(
      http.get(`${BASE}/v1/integrations/suno/voices`, () => {
        requests += 1;
        return HttpResponse.json({ items: [], next_cursor: null });
      }),
    );
    const { client } = mount(
      makeGeneration({ voice_id: 'voice-9', voice_source: 'request' }),
      vi.fn(),
      { cachedVoice: { id: 'voice-9', name: 'Sable' } },
    );
    expect(screen.getByText(/Voice · Sable/)).toBeTruthy();
    expect(requests).toBe(0);
    client.clear();
  });

  it('offers Choose a voice and the artist profile link for an artist voice failure', async () => {
    const onchoosevoice = vi.fn();
    const { client } = mount(
      makeGeneration({
        status: 'failed',
        error_code: 'suno_voice_not_found',
        voice_source: 'artist',
        voice_id: 'voice-1',
      }),
      vi.fn(),
      { onchoosevoice },
    );
    expect(screen.getByText(m.suno_generation_error_voice_not_found_artist())).toBeTruthy();
    expect(
      screen
        .getByRole('link', { name: m.suno_generation_action_artist_profile() })
        .getAttribute('href'),
    ).toBe('/app/artists/artist-a/profile');
    await fireEvent.click(
      screen.getByRole('button', { name: m.suno_generation_action_choose_voice() }),
    );
    expect(onchoosevoice).toHaveBeenCalledOnce();
    client.clear();
  });
});
