import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { get } from 'svelte/store';
import { QueryClient } from '@tanstack/svelte-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';
import { server } from '../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../mocks/config';
import { makeUserProfile } from '../../../mocks/factories/user';
import { clearAuth, setUser } from '$lib/stores/auth';
import { adminKeys } from '$lib/queries/admin';
import QueryHost, { hostProps } from '$lib/components/legal/testing/QueryHost.svelte';
import { toasts } from '$lib/stores/toasts';
import SignupBonusCard from './SignupBonusCard.svelte';
import { SignupBonusDraft } from './SignupBonusDraft.svelte';

const settings = {
  tokens: 500,
  daily_limit: 100,
  updated_at: null,
  granted_last_24h: 7,
  granted_total: 42,
  granted_tokens_total: 21_000,
  held: 0,
};

function renderCard(role: 'admin' | 'superadmin' = 'superadmin') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  setUser(makeUserProfile({ role }));
  const draft = new SignupBonusDraft();
  const view = render(QueryHost, { props: hostProps(queryClient, SignupBonusCard, { draft }) });
  return { ...view, queryClient, draft };
}

beforeEach(() => clearAuth());
afterEach(() => {
  cleanup();
  clearAuth();
});

describe('SignupBonusCard', () => {
  it('confirms and sends only the changed value', async () => {
    const sentBodies: unknown[] = [];
    server.use(
      http.patch(`${BASE}/v1/admin/signup-bonus`, async ({ request }) => {
        const body = await request.json();
        sentBodies.push(body);
        return HttpResponse.json({ ...settings, tokens: 200 });
      }),
    );
    const { queryClient } = renderCard();
    const tokens = await screen.findByRole('spinbutton', { name: 'Tokens per new user' });

    await fireEvent.input(tokens, { target: { value: '200' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('dialog').textContent).toContain(
      'The current amount will change from 500 to 200 tokens per verified user.',
    );
    await fireEvent.click(screen.getByRole('dialog').querySelector('button:last-child')!);
    expect(sentBodies).toEqual([]);

    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const dialog = screen.getByRole('dialog');
    await fireEvent.click(dialog.querySelector('button:last-child')!);
    await waitFor(() => expect(sentBodies).toEqual([{ tokens: 200 }]));
    await waitFor(() =>
      expect(queryClient.getQueryData(adminKeys.signupBonus())).toMatchObject({ tokens: 200 }),
    );
  });

  it.each(['-1', '10001', '1.5', ''])(
    'keeps Save disabled for invalid token value %s',
    async (value) => {
      renderCard();
      const tokens = await screen.findByRole('spinbutton', { name: 'Tokens per new user' });
      await fireEvent.input(tokens, { target: { value } });

      expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(
        true,
      );
      expect(screen.getByText('Enter a whole number from 0 to 10,000.')).toBeTruthy();
    },
  );

  it('keeps a typed draft after a failed save and a background refetch', async () => {
    let serverTokens = 500;
    server.use(
      http.get(`${BASE}/v1/admin/signup-bonus`, () =>
        HttpResponse.json({ ...settings, tokens: serverTokens }),
      ),
      http.patch(`${BASE}/v1/admin/signup-bonus`, () =>
        HttpResponse.json(
          { error: 'server_error', message: 'Save failed', status_code: 500 },
          { status: 500 },
        ),
      ),
    );
    const { queryClient } = renderCard();
    const tokens = await screen.findByRole('spinbutton', { name: 'Tokens per new user' });
    await fireEvent.input(tokens, { target: { value: '200' } });

    serverTokens = 700;
    await queryClient.refetchQueries({ queryKey: adminKeys.signupBonus() });
    expect((tokens as HTMLInputElement).value).toBe('200');

    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await fireEvent.click(screen.getByRole('dialog').querySelector('button:last-child')!);
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Something went wrong. Please try again.',
    );
    expect((tokens as HTMLInputElement).value).toBe('200');
  });

  it('lets an untouched field follow the server, and never sends it', async () => {
    let serverTokens = 300;
    const sentBodies: unknown[] = [];
    server.use(
      http.get(`${BASE}/v1/admin/signup-bonus`, () =>
        HttpResponse.json({ ...settings, tokens: serverTokens }),
      ),
      http.patch(`${BASE}/v1/admin/signup-bonus`, async ({ request }) => {
        sentBodies.push(await request.json());
        return HttpResponse.json({ ...settings, tokens: serverTokens, daily_limit: 50 });
      }),
    );
    const { queryClient, draft } = renderCard();
    const tokens = await screen.findByRole('spinbutton', { name: 'Tokens per new user' });

    serverTokens = 200; // another admin lowered it
    await queryClient.refetchQueries({ queryKey: adminKeys.signupBonus() });
    await waitFor(() => expect((tokens as HTMLInputElement).value).toBe('200'));
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);

    await fireEvent.input(screen.getByRole('spinbutton', { name: 'Bonuses per 24 hours' }), {
      target: { value: '50' },
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await fireEvent.click(screen.getByRole('dialog').querySelector('button:last-child')!);

    expect(await screen.findByText('Saved')).toBeTruthy();
    expect(sentBodies).toEqual([{ daily_limit: 50 }]);
    expect([draft.tokens, draft.dailyLimit]).toEqual([null, null]);
  });

  it('reports every released bonus when the card goes away during a release', async () => {
    let requests = 0;
    let finishSecond = () => {};
    const second = new Promise<void>((resolve) => (finishSecond = resolve));
    server.use(
      http.get(`${BASE}/v1/admin/signup-bonus`, () =>
        HttpResponse.json({ ...settings, held: 500 }),
      ),
      http.post(`${BASE}/v1/admin/signup-bonus/release`, async () => {
        requests += 1;
        if (requests === 2) await second;
        return HttpResponse.json({ released: 200, held: 500 - 200 * requests });
      }),
    );
    const { queryClient, unmount } = renderCard();
    await fireEvent.click(await screen.findByRole('button', { name: 'Release waiting bonuses' }));
    await waitFor(() => expect(requests).toBe(2));

    unmount();
    finishSecond();

    await waitFor(() =>
      expect(get(toasts).map((toast) => toast.message)).toContain(
        'Released 400 bonuses before the page changed.',
      ),
    );
    expect(requests).toBe(2);
    await waitFor(() =>
      expect(queryClient.getQueryState(adminKeys.signupBonus())?.isInvalidated).toBe(true),
    );
  });

  it('releases held bonuses in batches until none remain', async () => {
    let held = 413;
    const batchSizes = [200, 200, 13];
    const released: number[] = [];
    server.use(
      http.get(`${BASE}/v1/admin/signup-bonus`, () => HttpResponse.json({ ...settings, held })),
      http.post(`${BASE}/v1/admin/signup-bonus/release`, () => {
        const count = batchSizes[released.length] ?? 0;
        released.push(count);
        held -= count;
        return HttpResponse.json({ released: count, held });
      }),
    );
    renderCard();
    await fireEvent.click(await screen.findByRole('button', { name: 'Release waiting bonuses' }));

    await waitFor(() => expect(released).toEqual([200, 200, 13]));
    expect(await screen.findByText('All waiting bonuses were released.')).toBeTruthy();
  });

  it('stops release after a failed batch', async () => {
    let requests = 0;
    server.use(
      http.get(`${BASE}/v1/admin/signup-bonus`, () =>
        HttpResponse.json({ ...settings, held: 401 }),
      ),
      http.post(`${BASE}/v1/admin/signup-bonus/release`, () => {
        requests += 1;
        if (requests === 1) return HttpResponse.json({ released: 200, held: 201 });
        return HttpResponse.json(
          { error: 'server_error', message: 'Release failed', status_code: 500 },
          { status: 500 },
        );
      }),
    );
    renderCard();
    await fireEvent.click(await screen.findByRole('button', { name: 'Release waiting bonuses' }));

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Something went wrong. Please try again.',
    );
    expect(requests).toBe(2);
  });

  it('stops release when a batch releases nothing', async () => {
    let requests = 0;
    server.use(
      http.get(`${BASE}/v1/admin/signup-bonus`, () => HttpResponse.json({ ...settings, held: 9 })),
      http.post(`${BASE}/v1/admin/signup-bonus/release`, () => {
        requests += 1;
        return HttpResponse.json({ released: 0, held: 9 });
      }),
    );
    renderCard();
    await fireEvent.click(await screen.findByRole('button', { name: 'Release waiting bonuses' }));

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Release stopped because no bonuses were released.',
    );
    expect(requests).toBe(1);
  });

  it('shows settings to a regular admin without edit or release controls', async () => {
    server.use(
      http.get(`${BASE}/v1/admin/signup-bonus`, () => HttpResponse.json({ ...settings, held: 4 })),
    );
    renderCard('admin');

    expect(await screen.findByText('Current amount per verified user: 500 tokens')).toBeTruthy();
    expect(screen.getByText('Users who got a bonus: 42')).toBeTruthy();
    expect(screen.queryByRole('spinbutton')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Release waiting bonuses' })).toBeNull();
  });
});
