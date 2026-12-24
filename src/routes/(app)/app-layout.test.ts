import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { Component } from 'svelte';
import QueryHarness from '../../tests/QueryHarness.svelte';
import { setAuthStatus } from '$lib/stores/auth';
import { captureSunoReturn, clearSunoReturn } from '$lib/integrations/sunoReturn';
import { sunoKeys } from '$lib/queries/sunoLink';

vi.hoisted(() => {
  if (typeof window !== 'undefined' && !window.matchMedia) {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({
        matches: false,
        addListener() {},
        removeListener() {},
        addEventListener() {},
        removeEventListener() {},
        dispatchEvent: () => false,
      }),
    });
  }
});

const layoutState = vi.hoisted(() => ({
  url: 'http://localhost/projects',
  goto: vi.fn(),
}));

vi.mock('$app/stores', () => ({
  page: {
    subscribe: (fn: (value: unknown) => void) => {
      fn({ url: new URL(layoutState.url) });
      return () => {};
    },
  },
}));
vi.mock('$app/navigation', () => ({ goto: layoutState.goto }));
vi.mock('$lib/api/auth', () => ({ initAuth: vi.fn().mockResolvedValue(undefined) }));
vi.mock('$lib/services/contentCookie', () => ({ start: vi.fn(), stop: vi.fn() }));
vi.mock('$lib/queries/legal', () => ({
  currentLegalQueryOptions: () => ({ queryKey: ['test-legal'], queryFn: async () => null }),
}));

import { initAuth } from '$lib/api/auth';
import Harness from './AppLayoutHarness.svelte';

afterEach(() => {
  cleanup();
  setAuthStatus('unknown');
  layoutState.url = 'http://localhost/projects';
  vi.clearAllMocks();
  clearSunoReturn();
});

function show(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  render(QueryHarness, {
    props: { component: Harness as Component<object>, componentProps: {}, client },
  });
  return client;
}

it('does not re-initialise auth that is already known', async () => {
  setAuthStatus('unauthenticated');
  const client = show();
  expect(await screen.findByText('Authenticated route content')).toBeTruthy();
  await waitFor(() => expect(initAuth).not.toHaveBeenCalled());
  client.clear();
});

it('initializes auth on a direct deep link when status is unknown', async () => {
  setAuthStatus('unknown');
  const client = show();
  await waitFor(() => expect(initAuth).toHaveBeenCalledTimes(1));
  client.clear();
});

it('keeps path and query when it sends a signed-out visitor to login', async () => {
  layoutState.url = 'http://localhost/billing?success=true';
  setAuthStatus('unauthenticated');
  const client = show();

  await waitFor(() =>
    expect(layoutState.goto).toHaveBeenCalledWith('/login?redirect=%2Fbilling%3Fsuccess%3Dtrue', {
      replaceState: true,
    }),
  );
  client.clear();
});

it('clears cached voices and refreshes account data after a connected return', async () => {
  setAuthStatus('authenticated');
  captureSunoReturn(
    { pathname: '/projects', search: '', hash: '#suno=connected' } as Location,
    { state: null, replaceState: vi.fn() } as unknown as History,
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sunoKeys.voice('voice-1'), { id: 'voice-1' });
  client.setQueryData(sunoKeys.account(), { credits_remaining: 7 });
  const remove = vi.spyOn(client, 'removeQueries');
  const invalidate = vi.spyOn(client, 'invalidateQueries').mockResolvedValue(undefined);
  show(client);

  await waitFor(() => expect(remove).toHaveBeenCalledWith({ queryKey: sunoKeys.voices() }));
  expect(client.getQueryData(sunoKeys.voice('voice-1'))).toBeUndefined();
  expect(invalidate).toHaveBeenCalledWith({ queryKey: sunoKeys.account() });
  client.clear();
});
