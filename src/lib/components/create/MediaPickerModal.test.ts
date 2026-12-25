import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import QueryHarness from '../../../tests/QueryHarness.svelte';
import { IntersectingObserver } from '../../../tests/intersectingObserver';
import { makeLibraryAssetItem } from '../../../mocks/factories/library';
import { server } from '../../../mocks/server';
import { MOCK_BASE_URL } from '../../../mocks/config';
import MediaPickerModal from './MediaPickerModal.svelte';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('MediaPickerModal audio exclusion', () => {
  it('does not offer audio or request an audio list when audio is among the model types', async () => {
    const requestedTypes: string[] = [];
    server.use(
      http.get(`${MOCK_BASE_URL}/v1/library`, ({ request }) => {
        requestedTypes.push(new URL(request.url).searchParams.get('media_type') ?? '');
        return HttpResponse.json({ items: [], limit: 30, has_more: false, next_cursor: null });
      }),
    );
    const onclose = () => {};
    const onselect = () => {};
    render(QueryHarness, {
      props: {
        component: MediaPickerModal as Component<object>,
        componentProps: {
          open: true,
          mediaTypes: ['image', 'audio'],
          onclose,
          onselect,
        },
        client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
      },
    });

    await waitFor(() => expect(requestedTypes.length).toBeGreaterThan(0));
    expect(requestedTypes.every((type) => type === 'image')).toBe(true);
    expect(screen.queryByRole('button', { name: /audio/i })).toBeNull();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('MediaPickerModal request failures', () => {
  const failure = () =>
    HttpResponse.json(
      { error: 'server_error', message: 'failed', status_code: 500 },
      { status: 500 },
    );

  function open() {
    vi.stubGlobal('IntersectionObserver', IntersectingObserver);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(QueryHarness, {
      props: {
        component: MediaPickerModal as Component<object>,
        componentProps: { open: true, mediaTypes: ['image'], onclose() {}, onselect() {} },
        client,
      },
    });
    return client;
  }

  it.each(['Uploads', 'Generated'])('%s: a failed first load is not an empty list', async (tab) => {
    server.use(http.get(`${MOCK_BASE_URL}/v1/library`, failure));
    open();
    await fireEvent.click(screen.getByRole('tab', { name: tab }));
    expect((await screen.findByRole('alert')).textContent).toContain('Failed to load library');
    expect(screen.queryByText(/No (uploads|generated media) yet/)).toBeNull();
  });

  it.each([
    ['Uploads', 'No uploads yet'],
    ['Generated', 'No generated media yet'],
  ])('%s: an empty list that fails to refresh offers a retry', async (tab, emptyText) => {
    server.use(
      http.get(`${MOCK_BASE_URL}/v1/library`, () =>
        HttpResponse.json({ items: [], limit: 30, has_more: false, next_cursor: null }),
      ),
    );
    const client = open();
    await fireEvent.click(screen.getByRole('tab', { name: tab }));
    await screen.findByText(emptyText);
    server.use(http.get(`${MOCK_BASE_URL}/v1/library`, failure));
    await client.refetchQueries({ queryKey: ['library'] });
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it.each([
    ['Uploads', 'upload'],
    ['Generated', 'output'],
  ])('%s: a failing next page is requested once and retried on request', async (tab, source) => {
    let nextPageReads = 0;
    let failing = true;
    server.use(
      http.get(`${MOCK_BASE_URL}/v1/library`, ({ request }) => {
        const query = new URL(request.url).searchParams;
        if (query.get('source') !== source)
          return HttpResponse.json({ items: [], limit: 30, has_more: false, next_cursor: null });
        if (!query.has('cursor'))
          return HttpResponse.json({
            items: [makeLibraryAssetItem({ asset_ref: `${source}:1` })],
            limit: 30,
            has_more: true,
            next_cursor: 'next',
          });
        nextPageReads++;
        if (failing) return failure();
        return HttpResponse.json({
          items: [makeLibraryAssetItem({ asset_ref: `${source}:2` })],
          limit: 30,
          has_more: false,
          next_cursor: null,
        });
      }),
    );
    open();
    await fireEvent.click(screen.getByRole('tab', { name: tab }));
    const retry = await screen.findByRole('button', { name: 'Try again' });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(nextPageReads).toBe(1);

    failing = false;
    await fireEvent.click(retry);
    await waitFor(() => expect(document.querySelectorAll('button[aria-pressed]')).toHaveLength(2));
    expect(screen.queryByRole('status')).toBeNull();
  });
});
