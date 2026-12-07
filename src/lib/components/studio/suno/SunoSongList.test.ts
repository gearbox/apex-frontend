import { afterEach, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import type { Component } from 'svelte';
import { http, HttpResponse } from 'msw';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL } from '../../../../mocks/config';
import { setSunoMockState } from '../../../../mocks/handlers/integrations';
import SunoSongList from './SunoSongList.svelte';

afterEach(() => {
  cleanup();
  server.resetHandlers();
});

function mount(overrides: Record<string, unknown> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onpick = vi.fn();
  const view = render(QueryHarness, {
    props: {
      component: SunoSongList as Component<object>,
      client,
      componentProps: { enabled: true, onpick, ...overrides },
    },
  });
  return { ...view, client, onpick };
}

it('keeps loaded songs visible when a next-page request fails', async () => {
  server.use(
    http.get(`${MOCK_BASE_URL}/v1/integrations/suno/songs`, ({ request }) => {
      if (new URL(request.url).searchParams.has('cursor')) {
        return HttpResponse.json(
          { error: 'suno_unavailable', message: '', status_code: 503 },
          { status: 503 },
        );
      }
      return HttpResponse.json({
        items: [
          {
            id: 'song',
            title: 'Still visible',
            duration_ms: 1000,
            created_at: '2026-01-01T00:00:00Z',
            has_lyrics: true,
            image_url: null,
          },
        ],
        next_cursor: 'next',
      });
    }),
  );
  const { client } = mount();
  await screen.findByText('Still visible');
  await fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
  await screen.findByRole('button', { name: 'Retry' });
  expect(screen.getByText('Still visible')).toBeTruthy();
  client.clear();
});

it('disables a song while it is being read and announces the busy row', async () => {
  setSunoMockState({
    connected: true,
    status: 'active',
    scopes: null,
    connected_at: null,
    can_generate: false,
  });
  const { client } = mount({ busyId: 'credit-processing-song' });
  const song = await screen.findByText('Suno song 1');
  const button = song.closest('button');
  expect(button?.hasAttribute('disabled')).toBe(true);
  expect(screen.getByText('Reading…')).toBeTruthy();
  client.clear();
});
