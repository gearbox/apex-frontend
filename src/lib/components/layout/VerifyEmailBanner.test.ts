import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';
import { server } from '../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../mocks/config';
import { makeUserProfile } from '../../../mocks/factories/user';
import { clearAuth, setUser } from '$lib/stores/auth';
import QueryHost, { hostProps } from '$lib/components/legal/testing/QueryHost.svelte';
import { startProfileVerificationFocusRefresh } from '$lib/services/profileVerificationFocus';
import VerifyEmailBanner from './VerifyEmailBanner.svelte';

function renderBanner(userId = 'usr_mock_001') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(QueryHost, {
    props: hostProps(queryClient, VerifyEmailBanner, { userId }),
  });
}

beforeEach(() => {
  clearAuth();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  clearAuth();
  sessionStorage.clear();
});

describe('VerifyEmailBanner', () => {
  it('does not render for a verified user', async () => {
    setUser(makeUserProfile({ id: 'usr_mock_001', email_verified: true }));
    renderBanner();

    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  });

  it('does not render when the current bonus is zero', async () => {
    setUser(makeUserProfile({ id: 'usr_mock_001', email_verified: false }));
    let reads = 0;
    server.use(
      http.get(`${BASE}/v1/billing/signup-bonus`, () => {
        reads += 1;
        return HttpResponse.json({ tokens: 0 });
      }),
    );
    renderBanner();

    await waitFor(() => expect(reads).toBe(1));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('stays dismissed for this user during the browser session', async () => {
    setUser(makeUserProfile({ id: 'usr_mock_001', email_verified: false }));
    const first = renderBanner();
    const banner = await screen.findByRole('status');
    expect(banner.textContent).toContain('Current offer: 500.');
    await fireEvent.click(screen.getByRole('button', { name: 'Dismiss sign-up bonus notice' }));
    expect(screen.queryByRole('status')).toBeNull();

    first.unmount();
    renderBanner();
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  });

  it('disappears when a focus refresh finds the email verified', async () => {
    setUser(makeUserProfile({ id: 'usr_mock_001', email_verified: false }));
    server.use(
      http.get(`${BASE}/v1/users/me`, () =>
        HttpResponse.json({
          ...makeUserProfile({ id: 'usr_mock_001', email_verified: true }),
          locale: 'en',
          is_active: true,
        }),
      ),
    );
    const stop = startProfileVerificationFocusRefresh(); // the app layout does this
    renderBanner();
    expect(await screen.findByRole('status')).toBeTruthy();

    window.dispatchEvent(new Event('focus'));

    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    stop();
  });
});
