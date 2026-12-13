import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';

const route = vi.hoisted(() => ({
  url: 'http://localhost/connect/authorize?error=invalid_client',
}));
vi.mock('$app/stores', () => ({
  page: {
    subscribe(run: (value: { url: URL }) => void) {
      run({ url: new URL(route.url) });
      return () => {};
    },
  },
}));

import apiClient from '$lib/api/client';
import Page from './+page.svelte';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('C11 shows the contract start error without making an MCP API call', () => {
  route.url = 'http://localhost/connect/authorize?error=invalid_client';
  const get = vi.spyOn(apiClient, 'GET');
  render(Page);
  expect(
    screen.getByRole('heading', {
      name: 'This connection could not be started. Remove the connector in your app and add it again.',
    }),
  ).toBeTruthy();
  expect(get).not.toHaveBeenCalled();
});
