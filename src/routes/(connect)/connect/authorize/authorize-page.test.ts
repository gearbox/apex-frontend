import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/svelte';
import { locale } from '$lib/stores/locale';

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
  locale.set('en');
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
  expect(document.title).toContain('Vex.pics');
  expect(document.title).not.toContain('Claude');
  expect(get).not.toHaveBeenCalled();
});

it('R8 localizes the title without putting the client name in browser chrome', async () => {
  route.url = 'http://localhost/connect/authorize?error=invalid_client';
  locale.set('ru');
  render(Page);

  await waitFor(() => expect(document.title).toContain('Подключить приложение —'));
  expect(document.title).toContain('Vex.pics');
  expect(document.title).not.toContain('Claude');
});
