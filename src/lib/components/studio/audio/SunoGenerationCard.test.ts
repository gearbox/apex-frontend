import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { Component } from 'svelte';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { makeSunoGeneration, makeSunoSongVersion } from '../../../../mocks/factories/studio';
import { SunoDownloadFlow } from '$lib/studio/sunoDownloadFlow.svelte';
import * as m from '$paraglide/messages';

const mocks = vi.hoisted(() => ({ startSunoConnect: vi.fn().mockResolvedValue(undefined) }));
vi.mock('$lib/queries/sunoLink', () => ({ startSunoConnect: mocks.startSunoConnect }));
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

function mount(generation: ReturnType<typeof makeSunoGeneration>, onselectkeep = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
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
      },
      client,
    },
  });
  return { ...view, client, onselectkeep };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('SunoGenerationCard', () => {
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
});
