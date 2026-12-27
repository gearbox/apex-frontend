import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { productInfo } from '$lib/stores/product';

const testState = vi.hoisted(() => ({
  url: 'http://localhost/register',
  goto: vi.fn(),
  register: vi.fn().mockResolvedValue(undefined),
  google: vi.fn(),
  updateLocale: vi.fn().mockResolvedValue(undefined),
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
vi.mock('$lib/api/auth', () => ({
  register: testState.register,
  AuthError: class AuthError extends Error {},
  AuthOperationCancelledError: class AuthOperationCancelledError extends Error {},
}));
vi.mock('$lib/api/oauth', () => ({ startOAuthSignIn: testState.google }));
vi.mock('$lib/api/user', () => ({ updateUserLocale: testState.updateLocale }));
vi.mock('$lib/legal/signupLegalForm.svelte', () => ({
  createSignupLegalForm: () => ({
    currentLegal: [],
    currentLegalQuery: { isError: false },
    exactDocuments: { error: false, reload: vi.fn() },
    state: { valid: true, acceptanceFields: undefined },
    loading: false,
    canSubmit: true,
    refresh: vi.fn(),
  }),
}));

import Page from './+page.svelte';
import QueryHost, { hostProps } from '$lib/components/legal/testing/QueryHost.svelte';

beforeEach(() => {
  testState.url = 'http://localhost/register';
  productInfo.set(null);
  vi.clearAllMocks();
});
afterEach(() => {
  cleanup();
  productInfo.set(null);
});

it('C5 returns after signup, sends the same returnTo to Google, and carries it to Login', async () => {
  const returnTo = '/connect/authorize?request=abcDEF_0123456789';
  testState.url = `http://localhost/register?redirect=${encodeURIComponent(returnTo)}`;
  productInfo.set({
    product: 'vex',
    display_name: 'Vex.pics',
    age_gate: 'none',
    allowed_auth_methods: ['email_password', 'google_oauth'],
    content_rating: 'permissive',
    payment_providers: [],
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(QueryHost, { props: hostProps(queryClient, Page, {}) });

  expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe(
    `/login?redirect=${encodeURIComponent(returnTo)}`,
  );
  await fireEvent.click(screen.getByRole('button', { name: /continue with google/i }));
  expect(testState.google).toHaveBeenCalledWith('google', returnTo);

  await fireEvent.input(screen.getByLabelText('Email address'), {
    target: { value: 'new@example.test' },
  });
  await fireEvent.input(screen.getByLabelText('Password'), {
    target: { value: 'secure-password' },
  });
  await fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await waitFor(() => expect(testState.register).toHaveBeenCalledTimes(1));
  expect(testState.register).toHaveBeenCalledWith(
    'new@example.test',
    'secure-password',
    undefined,
    [],
  );
  await waitFor(() =>
    expect(testState.goto).toHaveBeenCalledWith(returnTo, { replaceState: true }),
  );
});
