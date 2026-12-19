import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import { server } from '../../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../../mocks/config';
import { makeCastMemberSummary } from '../../../../../mocks/factories/studio';
import QueryHarness from '../../../../../tests/QueryHarness.svelte';
import type { Component } from 'svelte';
import * as m from '$paraglide/messages';

const pageState = vi.hoisted(() => ({
  value: { url: new URL('http://localhost/app/cast') },
  listeners: [] as Array<(value: { url: URL }) => void>,
}));
vi.mock('$app/stores', () => ({
  page: {
    subscribe: (run: (value: typeof pageState.value) => void) => {
      pageState.listeners.push(run);
      run(pageState.value);
      return () => {
        pageState.listeners = pageState.listeners.filter((listener) => listener !== run);
      };
    },
  },
}));
import Page from './+page.svelte';

afterEach(() => {
  cleanup();
  server.resetHandlers();
  vi.unstubAllGlobals();
});

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(QueryHarness, {
    props: { component: Page as Component<object>, componentProps: {}, client },
  });
  return client;
}

describe('cast index route', () => {
  it('shows an empty state, the hub switch, and a single page heading', async () => {
    mount();
    await screen.findByRole('heading', { name: m.studio_cast_empty_title() });
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('navigation', { name: m.studio_cast_switch_aria() })).toBeTruthy();
    expect(
      screen.getByRole('link', { name: m.studio_cast_first_member() }).getAttribute('href'),
    ).toBe('/app/cast/new');
  });

  it('retries a failed next page only after a tap', async () => {
    let nextRequests = 0;
    let intersection: IntersectionObserverCallback | undefined;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: IntersectionObserverCallback) {
          intersection = callback;
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const first = makeCastMemberSummary({ id: 'cast-first', name: 'Mira' });
    server.use(
      http.get(`${BASE}/v1/studio/cast`, ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        if (!cursor)
          return HttpResponse.json({
            items: [first],
            limit: 1,
            has_more: true,
            next_cursor: 'next',
          });
        nextRequests += 1;
        if (nextRequests === 1)
          return HttpResponse.json(
            { error: 'temporarily_unavailable', message: 'failed', status_code: 503 },
            { status: 503 },
          );
        return HttpResponse.json({
          items: [makeCastMemberSummary({ id: 'cast-second', name: 'Iris' })],
          limit: 1,
          has_more: false,
          next_cursor: null,
        });
      }),
    );
    mount();
    await screen.findByText('Mira');
    await waitFor(() => expect(intersection).toBeDefined());
    intersection?.(
      [{ isIntersecting: true } as IntersectionObserverEntry],
      {} as IntersectionObserver,
    );
    await screen.findByText(m.studio_cast_next_page_error());
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(nextRequests).toBe(1);
    await fireEvent.click(screen.getByRole('button', { name: m.common_retry() }));
    await screen.findByText('Iris');
    expect(nextRequests).toBe(2);
  });
});
