import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import type { Writable } from 'svelte/store';
import QueryHarness from '../../../../../../tests/QueryHarness.svelte';
import { server } from '../../../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../../../mocks/config';
import { makeArtist, makeProjectProfile } from '../../../../../../mocks/factories/studio';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/stores', () => ({
  page: {
    subscribe: (fn: (value: unknown) => void) => {
      fn({
        params: { projectId: 'p' },
        url: new URL('http://localhost/app/studio/p'),
        route: { id: '/(app)/(workspace)/app/studio/[projectId]' },
      });
      return () => {};
    },
  },
}));
vi.mock('$lib/utils/breakpoints', async () => {
  const { writable } = await import('svelte/store');
  return { isDesktop: writable(false) };
});

import { isDesktop } from '$lib/utils/breakpoints';
import Harness from './ProjectOverviewHarness.svelte';

afterEach(() => {
  cleanup();
  (isDesktop as Writable<boolean>).set(false);
});

it('mobile shows one h1 and the project details', async () => {
  server.use(
    http.get(`${BASE}/v1/studio/projects/p`, () =>
      HttpResponse.json(
        makeProjectProfile({
          library_project_id: 'p',
          name: 'Summer album',
          release_kind: 'album',
          artist_id: 'iris',
          concept: 'A long idea about finding home.',
        }),
      ),
    ),
    http.get(`${BASE}/v1/studio/artists`, () =>
      HttpResponse.json({
        items: [makeArtist({ id: 'iris', name: 'Iris' })],
        limit: 50,
        has_more: false,
        next_cursor: null,
      }),
    ),
    http.get(`${BASE}/v1/studio/projects/p/tracks`, () => HttpResponse.json([])),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { container } = render(QueryHarness, {
    props: { component: Harness as Component<object>, componentProps: {}, client },
  });
  expect(await screen.findByRole('heading', { name: 'Summer album' })).toBeTruthy();
  expect(screen.getByText('Album · Iris')).toBeTruthy();
  expect(screen.getByText('A long idea about finding home.')).toBeTruthy();
  expect(container.querySelectorAll('h1')).toHaveLength(1);
  expect(container.querySelector('.workspace-scroll')).toBeTruthy();
  await fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
  expect(screen.getByRole('button', { name: 'Show less' }).getAttribute('aria-expanded')).toBe(
    'true',
  );
  client.clear();
});

it('shows album artwork and description and renders the server response after remove', async () => {
  const artwork = {
    source: 'project' as const,
    distribution_ready: true,
    asset: {
      media_type: 'image' as const,
      original: {
        url: '/v1/content/uploads/album.jpg',
        width: 3000,
        height: 3000,
        content_type: 'image/jpeg',
        size_bytes: 200_000,
      },
      variants: [
        { label: 'md', width: 512, height: 512, url: '/v1/content/uploads/album-md.webp' },
      ],
      asset_ref: null,
    },
  };
  let profile = makeProjectProfile({
    library_project_id: 'p',
    name: 'Summer album',
    artwork,
    description: 'A short release story.\nMade over the summer.',
  });
  server.use(
    http.get(`${BASE}/v1/studio/projects/p`, () => HttpResponse.json(profile)),
    http.get(`${BASE}/v1/studio/artists`, () =>
      HttpResponse.json({ items: [], limit: 50, has_more: false, next_cursor: null }),
    ),
    http.get(`${BASE}/v1/studio/projects/p/tracks`, () => HttpResponse.json([])),
    http.delete(`${BASE}/v1/studio/projects/p/artwork`, () => {
      profile = { ...profile, artwork: null };
      return HttpResponse.json(profile);
    }),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(QueryHarness, {
    props: { component: Harness as Component<object>, componentProps: {}, client },
  });
  expect(await screen.findByText('Ready for stores')).toBeTruthy();
  expect(screen.getByText(/A short release story/).textContent).toBe(
    'A short release story.\nMade over the summer.',
  );
  expect(screen.getByRole('button', { name: 'Copy description' })).toBeTruthy();
  await fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  const confirmation = await screen.findByRole('dialog');
  expect(
    within(confirmation).getByText('Tracks without their own art will have none.'),
  ).toBeTruthy();
  await fireEvent.click(within(confirmation).getByRole('button', { name: 'Remove' }));
  expect(await screen.findByText('No artwork yet')).toBeTruthy();
  client.clear();
});
