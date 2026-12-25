import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { IntersectingObserver } from '../../../../tests/intersectingObserver';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { makeLibraryAssetItem } from '../../../../mocks/factories/library';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('$app/stores', () => ({
  page: {
    subscribe: (fn: (value: { url: URL }) => void) => {
      fn({ url: new URL('http://localhost/library') });
      return () => {};
    },
  },
}));
import Page from './+page.svelte';

const failure = () =>
  HttpResponse.json(
    { error: 'server_error', message: 'failed', status_code: 500 },
    { status: 500 },
  );
const assets = (ref: string, next: string | null) =>
  HttpResponse.json({
    items: [makeLibraryAssetItem({ asset_ref: `output:${ref}`, display_title: ref })],
    limit: 30,
    has_more: next !== null,
    next_cursor: next,
  });
const card = (ref: string) => screen.queryAllByRole('button', { name: new RegExp(ref) });
let client: QueryClient;

beforeEach(() => vi.stubGlobal('IntersectionObserver', IntersectingObserver));
afterEach(() => {
  cleanup();
  client.clear();
  vi.unstubAllGlobals();
});

function show() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(QueryHarness, {
    props: { component: Page as Component<object>, componentProps: {}, client },
  });
}

it('keeps the grid when a later page fails, asks once and retries on request', async () => {
  let nextPageReads = 0;
  let failing = true;
  server.use(
    http.get(`${BASE}/v1/library`, ({ request }) => {
      if (!new URL(request.url).searchParams.has('cursor')) return assets('first', 'next');
      nextPageReads++;
      return failing ? failure() : assets('second', null);
    }),
  );
  show();
  const retry = await screen.findByRole('button', { name: 'Try again' });
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(nextPageReads).toBe(1);
  expect(card('first').length).toBeGreaterThan(0);
  expect(screen.queryByText('Failed to load library')).toBeNull();

  failing = false;
  await fireEvent.click(retry);
  await waitFor(() => expect(card('second').length).toBeGreaterThan(0));
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});

it('keeps the grid when a background refresh fails', async () => {
  server.use(http.get(`${BASE}/v1/library`, () => assets('first', null)));
  show();
  await waitFor(() => expect(card('first').length).toBeGreaterThan(0));
  server.use(http.get(`${BASE}/v1/library`, failure));
  await client.refetchQueries({ queryKey: ['library'] });
  expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  expect(card('first').length).toBeGreaterThan(0);
  expect(screen.queryByText('Failed to load library')).toBeNull();
});

it('offers a retry when an empty library fails to refresh', async () => {
  const empty = { items: [], limit: 30, has_more: false, next_cursor: null };
  server.use(http.get(`${BASE}/v1/library`, () => HttpResponse.json(empty)));
  show();
  await screen.findByText(/^Your library is empty/);
  server.use(http.get(`${BASE}/v1/library`, failure));
  await client.refetchQueries({ queryKey: ['library'] });
  const retry = await screen.findByRole('button', { name: 'Try again' });

  server.use(http.get(`${BASE}/v1/library`, () => assets('first', null)));
  await fireEvent.click(retry);
  await waitFor(() => expect(card('first').length).toBeGreaterThan(0));
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
});

it('shows the full error only when nothing was ever loaded', async () => {
  server.use(http.get(`${BASE}/v1/library`, failure));
  show();
  expect(await screen.findByText('Failed to load library')).toBeTruthy();
});
