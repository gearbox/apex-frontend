import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { IntersectingObserver } from '../../../../tests/intersectingObserver';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { makeArtist, makeProjectProfile } from '../../../../mocks/factories/studio';
import { studioKeys } from '$lib/queries/studio';
import { locale } from '$lib/stores/locale';
import Page from './+page.svelte';
let reveal: () => void = () => {};
beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        reveal = () =>
          callback(
            [{ isIntersecting: true } as IntersectionObserverEntry],
            {} as IntersectionObserver,
          );
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  locale.set('en');
});
function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(QueryHarness, {
    props: { component: Page as Component<object>, componentProps: {}, client },
  });
  return client;
}
it('shows the empty state', async () => {
  const client = show();
  expect(await screen.findByText('Start a project. An album, an EP or a single.')).toBeTruthy();
  client.clear();
});
it('retains project cards on refetch error and caps the artist strip', async () => {
  const artists = Array.from({ length: 8 }, (_, i) =>
    makeArtist({ id: `a${i}`, name: `Artist ${i}` }),
  );
  const projects = [
    makeProjectProfile({ library_project_id: 'p1', name: 'With artist', artist_id: 'a0' }),
    makeProjectProfile({ library_project_id: 'p2', name: 'Solo' }),
  ];
  server.use(
    http.get(`${BASE}/v1/studio/projects`, () =>
      HttpResponse.json({ items: projects, limit: 30, has_more: false, next_cursor: null }),
    ),
    http.get(`${BASE}/v1/studio/artists`, () =>
      HttpResponse.json({ items: artists, limit: 50, has_more: false, next_cursor: null }),
    ),
  );
  const client = show();
  expect(await screen.findByText('With artist')).toBeTruthy();
  expect(await screen.findByText('Artist 0', { exact: true })).toBeTruthy();
  expect(screen.getByText(/No artist/)).toBeTruthy();
  expect(screen.queryByText('Artist 6')).toBeNull();
  server.use(
    http.get(`${BASE}/v1/studio/projects`, () =>
      HttpResponse.json(
        { error: 'server_error', message: 'failed', status_code: 500 },
        { status: 500 },
      ),
    ),
  );
  await client.refetchQueries({ queryKey: studioKeys.projects() });
  expect(await screen.findByText('With artist')).toBeTruthy();
  expect(await screen.findByRole('status')).toBeTruthy();
  client.clear();
});

it('loads the next project page when the sentinel appears', async () => {
  server.use(
    http.get(`${BASE}/v1/studio/projects`, ({ request }) => {
      const cursor = new URL(request.url).searchParams.get('cursor');
      return HttpResponse.json(
        cursor
          ? {
              items: [makeProjectProfile({ library_project_id: 'p2', name: 'Second page' })],
              limit: 30,
              has_more: false,
              next_cursor: null,
            }
          : {
              items: [makeProjectProfile({ library_project_id: 'p1', name: 'First page' })],
              limit: 30,
              has_more: true,
              next_cursor: 'next',
            },
      );
    }),
  );
  const client = show();
  await screen.findByText('First page');
  await act(async () => reveal());
  expect(await screen.findByText('Second page')).toBeTruthy();
  client.clear();
});

it('uses a counted track label and formats relative dates in the app locale', async () => {
  const yesterday = new Date(Date.now() - 86_400_000).toISOString();
  server.use(
    http.get(`${BASE}/v1/studio/projects`, () =>
      HttpResponse.json({
        items: [
          makeProjectProfile({
            library_project_id: 'p1',
            name: 'Yesterday release',
            track_count: 1,
            updated_at: yesterday,
          }),
        ],
        limit: 30,
        has_more: false,
        next_cursor: null,
      }),
    ),
    http.get(`${BASE}/v1/studio/artists`, () =>
      HttpResponse.json({ items: [], limit: 50, has_more: false, next_cursor: null }),
    ),
  );
  locale.set('en');
  const client = show();
  expect(await screen.findByText(/Tracks: 1/)).toBeTruthy();
  client.clear();
  cleanup();
  locale.set('ru');
  const russianClient = show();
  expect(await screen.findByText(/Треки: 1 · вчера/)).toBeTruthy();
  russianClient.clear();
});

it('requests a failing next page once while the sentinel stays in view', async () => {
  vi.stubGlobal('IntersectionObserver', IntersectingObserver);
  let nextPageReads = 0;
  server.use(
    http.get(`${BASE}/v1/studio/projects`, ({ request }) => {
      if (!new URL(request.url).searchParams.has('cursor'))
        return HttpResponse.json({
          items: [makeProjectProfile({ library_project_id: 'p1', name: 'First page' })],
          limit: 30,
          has_more: true,
          next_cursor: 'next',
        });
      nextPageReads++;
      return HttpResponse.json(
        { error: 'server_error', message: 'failed', status_code: 500 },
        { status: 500 },
      );
    }),
  );
  const client = show();
  expect(await screen.findByRole('status')).toBeTruthy();
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(nextPageReads).toBe(1);
  expect(screen.getByText('First page')).toBeTruthy();
  client.clear();
});
