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

  it('try keeping focuses the first Keep button', async () => {
    const onselectkeep = vi.fn();
    const firstSong = makeSunoSongVersion({
      id: 'song-a',
      generation_id: 'generation-a',
      position: 0,
      title: 'First song',
      status: 'complete',
    });
    const { client } = mount(
      makeGeneration({
        status: 'failed',
        error_code: 'suno_generation_timeout',
        songs: [firstSong],
      }),
      onselectkeep,
    );
    await fireEvent.click(screen.getByRole('button', { name: m.suno_generation_action_keep() }));
    await waitFor(() =>
      expect(document.activeElement).toBe(document.querySelector('[data-song-keep-button]')),
    );
    expect(onselectkeep).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'generation-a' }),
      firstSong,
    );
    client.clear();
  });
});
