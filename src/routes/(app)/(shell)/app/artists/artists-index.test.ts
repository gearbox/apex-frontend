import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import { server } from '../../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../../mocks/config';
import { makeArtist } from '../../../../../mocks/factories/studio';
import { clearAuth, setAuth } from '$lib/stores/auth';
import { makeUserProfile } from '../../../../../mocks/factories/user';
import { studioKeys } from '$lib/queries/studio';
import QueryHarness from '../../../../../tests/QueryHarness.svelte';
import type { Component } from 'svelte';
import Page from './+page.svelte';
import * as m from '$paraglide/messages';

const routePage = vi.hoisted(() => ({
  value: { url: new URL('http://localhost/app/artists') },
  listeners: [] as Array<(value: { url: URL }) => void>,
}));
vi.mock('$app/stores', () => ({
  page: {
    subscribe: (run: (value: typeof routePage.value) => void) => {
      routePage.listeners.push(run);
      run(routePage.value);
      return () => {
        routePage.listeners = routePage.listeners.filter((listener) => listener !== run);
      };
    },
  },
}));

beforeEach(() => {
  setAuth(
    {
      accessToken: 'artist-index-access',
      refreshToken: 'artist-index-refresh',
      expiresAt: '2030-01-01T00:15:00.000Z',
      contentCookieExpiresAt: '2030-01-02T00:00:00.000Z',
    },
    makeUserProfile(),
  );
});
afterEach(() => {
  cleanup();
  clearAuth();
});

describe('artists index', () => {
  it('shows the cast switch', async () => {
    const list = {
      items: [makeArtist({ id: 'artist-switch', name: 'Mira Vale' })],
      limit: 50,
      has_more: false,
      next_cursor: null,
    };
    const assertSwitch = async (expected: 'empty' | 'list' | 'error') => {
      const nav = await screen.findByRole('navigation', { name: m.studio_cast_switch_aria() });
      expect(nav).toBeTruthy();
      expect(
        within(nav).getByRole('link', { name: m.artists_title() }).getAttribute('aria-current'),
      ).toBe('page');
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      if (expected === 'empty')
        await screen.findByRole('heading', { name: m.artists_empty_title() });
      if (expected === 'list') await screen.findByRole('heading', { name: 'Mira Vale' });
      if (expected === 'error')
        await screen.findByRole('heading', { name: m.artists_load_error_title() });
    };

    server.use(
      http.get(`${BASE}/v1/studio/artists`, () => HttpResponse.json({ ...list, items: [] })),
    );
    let client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(QueryHarness, {
      props: { component: Page as Component<object>, componentProps: {}, client },
    });
    await assertSwitch('empty');
    cleanup();
    client.clear();

    server.use(http.get(`${BASE}/v1/studio/artists`, () => HttpResponse.json(list)));
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(QueryHarness, {
      props: { component: Page as Component<object>, componentProps: {}, client },
    });
    await assertSwitch('list');
    cleanup();
    client.clear();

    server.use(http.get(`${BASE}/v1/studio/artists`, () => HttpResponse.error()));
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(QueryHarness, {
      props: { component: Page as Component<object>, componentProps: {}, client },
    });
    await assertSwitch('error');
    cleanup();
    client.clear();
  });

  it('a refetch error keeps the cards and shows a banner', async () => {
    const list = {
      items: [makeArtist({ id: 'artist-one', name: 'Mira Vale' })],
      limit: 50,
      has_more: false,
      next_cursor: null,
    };
    server.use(http.get(`${BASE}/v1/studio/artists`, () => HttpResponse.json(list)));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(QueryHarness, {
      props: { component: Page as Component<object>, componentProps: {}, client },
    });
    expect(await screen.findByRole('navigation', { name: 'Artists and cast' })).toBeTruthy();
    const card = await screen.findByRole('heading', { name: 'Mira Vale' });
    server.use(http.get(`${BASE}/v1/studio/artists`, () => HttpResponse.error()));
    await client.invalidateQueries({ queryKey: studioKeys.artists() });
    const notice = await screen.findByText("We couldn't refresh your artists.");
    const banner = notice.closest('[role="status"]') as HTMLElement;
    expect(banner).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Mira Vale' })).toBe(card);
    server.use(http.get(`${BASE}/v1/studio/artists`, () => HttpResponse.json(list)));
    await fireEvent.click(within(banner).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByText("We couldn't refresh your artists.")).toBeNull());
  });
});
