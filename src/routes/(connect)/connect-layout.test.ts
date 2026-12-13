import { afterEach, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { cleanup, render, screen, waitFor } from '@testing-library/svelte';
import QueryHarness from '../../tests/QueryHarness.svelte';
import type { Component } from 'svelte';
import { setAuthStatus, setUser } from '$lib/stores/auth';

const testState = vi.hoisted(() => ({
  url: 'http://localhost/connect/authorize?request=abcDEF_0123456789',
  goto: vi.fn(),
  initAuth: vi.fn(),
  eventStream: vi.fn(),
  contentStart: vi.fn(),
  contentStop: vi.fn(),
  pushInit: vi.fn(),
}));

vi.mock('$app/stores', () => ({
  page: {
    subscribe(run: (value: { url: URL }) => void) {
      run({ url: new URL(testState.url) });
      return () => {};
    },
  },
}));
vi.mock('$app/navigation', () => ({ goto: testState.goto }));
vi.mock('$lib/api/auth', () => ({ initAuth: testState.initAuth }));
vi.mock('$lib/queries/legal', () => ({
  currentLegalQueryOptions: () => ({ queryKey: ['connect-layout-legal'], queryFn: async () => [] }),
}));
vi.mock('$lib/services/eventStream', () => ({ EventStreamService: testState.eventStream }));
vi.mock('$lib/services/contentCookie', () => ({
  start: testState.contentStart,
  stop: testState.contentStop,
}));
vi.mock('$lib/stores/pushSubscription.svelte', () => ({
  pushSubscription: { init: testState.pushInit, reset: vi.fn() },
}));

import Layout from './ConnectLayoutHarness.svelte';

afterEach(() => {
  cleanup();
  setAuthStatus('unknown');
  setUser({
    id: 'user-1',
    email: 'person@example.test',
    display_name: 'Person',
    role: 'user',
    subscription_tier: 'free',
    email_verified: true,
    has_password: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    age_verified: true,
  });
  vi.clearAllMocks();
});

function renderLayout() {
  render(QueryHarness, {
    props: {
      component: Layout as Component<object>,
      componentProps: {},
      client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    },
  });
}

it('C4 preserves the path and query when redirecting an unauthenticated consent visit', async () => {
  setAuthStatus('unauthenticated');
  testState.url = 'http://localhost/connect/authorize?request=abcDEF_0123456789';
  renderLayout();
  await waitFor(() =>
    expect(testState.goto).toHaveBeenCalledWith(
      '/login?redirect=%2Fconnect%2Fauthorize%3Frequest%3DabcDEF_0123456789',
      { replaceState: true },
    ),
  );
});

it('initializes unknown auth state and starts none of the app-shell services (C16)', async () => {
  testState.initAuth.mockImplementation(async () => {
    setUser({
      id: 'user-1',
      email: 'person@example.test',
      display_name: 'Person',
      role: 'user',
      subscription_tier: 'free',
      email_verified: true,
      has_password: true,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      age_verified: true,
    });
    setAuthStatus('authenticated');
  });
  renderLayout();
  await waitFor(() => expect(testState.initAuth).toHaveBeenCalledTimes(1));
  expect(await screen.findByText('Authenticated consent content')).toBeTruthy();
  expect(testState.eventStream).not.toHaveBeenCalled();
  expect(testState.contentStart).not.toHaveBeenCalled();
  expect(testState.contentStop).not.toHaveBeenCalled();
  expect(testState.pushInit).not.toHaveBeenCalled();
});
