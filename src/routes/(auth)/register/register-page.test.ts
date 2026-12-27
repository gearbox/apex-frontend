import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';
import { server } from '../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../mocks/config';
import { legalKeys } from '$lib/queries/legal';
import { resetLegalState } from '$lib/stores/legal';

vi.mock('$app/environment', () => ({ browser: true }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
import { goto } from '$app/navigation';
vi.mock('$app/stores', () => ({
  page: {
    subscribe(run: (value: { url: URL }) => void) {
      run({ url: new URL('http://localhost/register') });
      return () => {};
    },
  },
}));

import Page from './+page.svelte';
import QueryHost, { hostProps } from '$lib/components/legal/testing/QueryHost.svelte';

const submitButton = () =>
  screen.getByRole('button', { name: /create account|sign up/i }) as HTMLButtonElement;

beforeEach(() => resetLegalState());
afterEach(() => cleanup());

describe('register page — legal acceptance', () => {
  it('keeps submit enabled while /current is refetching', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(QueryHost, { props: hostProps(queryClient, Page, {}) });

    await waitFor(() => expect(screen.getAllByRole('checkbox').length).toBeGreaterThan(0));
    for (const checkbox of await screen.findAllByRole('checkbox')) await fireEvent.click(checkbox);
    await waitFor(() => expect(submitButton().disabled).toBe(false));

    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    let markRefreshStarted!: () => void;
    const refreshStarted = new Promise<void>((resolve) => (markRefreshStarted = resolve));
    const fresh = await (await fetch(`${BASE}/v1/legal/current`)).json();
    server.use(
      http.get(`${BASE}/v1/legal/current`, async () => {
        markRefreshStarted();
        await gate;
        return HttpResponse.json(fresh);
      }),
    );
    const refresh = queryClient.refetchQueries({ queryKey: legalKeys.current() });
    try {
      await refreshStarted;
      expect(submitButton().disabled).toBe(false);
    } finally {
      release();
    }
    await refresh;
    await waitFor(() => expect(submitButton().disabled).toBe(false));
  });

  it('keeps the registration form available when the public bonus request fails', async () => {
    server.use(
      http.get(`${BASE}/v1/billing/signup-bonus`, () =>
        HttpResponse.json(
          { error: 'server_error', message: 'Bonus unavailable', status_code: 503 },
          { status: 503 },
        ),
      ),
    );
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(QueryHost, { props: hostProps(queryClient, Page, {}) });

    const email = await screen.findByLabelText('Email address');
    expect(screen.queryByText(/first songs and images/i)).toBeNull();
    for (const checkbox of await screen.findAllByRole('checkbox')) await fireEvent.click(checkbox);
    await fireEvent.input(email, { target: { value: 'bonus-test@example.com' } });
    await fireEvent.input(screen.getByLabelText('Password'), {
      target: { value: 'correct-horse-42' },
    });
    await waitFor(() => expect(submitButton().disabled).toBe(false));
    await fireEvent.click(submitButton());
    await waitFor(() => expect(goto).toHaveBeenCalled());
  });

  it('shows no bonus hint when the public amount is zero', async () => {
    server.use(http.get(`${BASE}/v1/billing/signup-bonus`, () => HttpResponse.json({ tokens: 0 })));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(QueryHost, { props: hostProps(queryClient, Page, {}) });

    await screen.findByLabelText('Email address');
    expect(screen.queryByText(/first songs and images/i)).toBeNull();
  });
});
