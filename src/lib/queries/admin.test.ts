import { describe, it, expect, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import {
  adminKeys,
  auditLogQueryOptions,
  adminOrgsQueryOptions,
  adminPaymentsQueryOptions,
  patchAdminUserMutationOptions,
  sendBroadcastMutationOptions,
  adminPaymentProvidersQueryOptions,
  adminPaymentCurrenciesQueryOptions,
  refreshAdminPaymentCurrenciesMutationOptions,
  setAdminCurrencySuppressedMutationOptions,
  updatePaymentProviderMutationOptions,
  adminSignupBonusQueryOptions,
  updateSignupBonusMutationOptions,
  releaseSignupBonusesMutationOptions,
} from './admin';
import { billingKeys } from '$lib/queries/billing';

describe('adminKeys', () => {
  it('all returns base key', () => {
    expect(adminKeys.all).toEqual(['admin']);
  });

  it('users returns key with params', () => {
    expect(adminKeys.users()).toEqual(['admin', 'users', {}]);
    expect(adminKeys.users({ role: 'admin' })).toEqual(['admin', 'users', { role: 'admin' }]);
  });

  it('orgs returns key with params', () => {
    expect(adminKeys.orgs()).toEqual(['admin', 'orgs', {}]);
    expect(adminKeys.orgs({ limit: 10 })).toEqual(['admin', 'orgs', { limit: 10 }]);
  });

  it('models returns key with params', () => {
    expect(adminKeys.models()).toEqual(['admin', 'models', {}]);
    expect(adminKeys.models({ enabled_only: true })).toEqual([
      'admin',
      'models',
      { enabled_only: true },
    ]);
  });

  it('payments returns key with params', () => {
    expect(adminKeys.payments()).toEqual(['admin', 'payments', {}]);
    expect(adminKeys.payments({ status: 'completed' })).toEqual([
      'admin',
      'payments',
      { status: 'completed' },
    ]);
  });

  it('accountBalance returns key with account id', () => {
    expect(adminKeys.accountBalance('acc_001')).toEqual(['admin', 'account-balance', 'acc_001']);
  });

  it('accountTransactions returns key with id and params', () => {
    expect(adminKeys.accountTransactions('acc_001')).toEqual([
      'admin',
      'account-txns',
      'acc_001',
      {},
    ]);
    expect(adminKeys.accountTransactions('acc_001', { limit: 5 })).toEqual([
      'admin',
      'account-txns',
      'acc_001',
      { limit: 5 },
    ]);
  });

  it('pricing returns key with params', () => {
    expect(adminKeys.pricing()).toEqual(['admin', 'pricing', {}]);
    expect(adminKeys.pricing({ active_only: true })).toEqual([
      'admin',
      'pricing',
      { active_only: true },
    ]);
  });

  it('generates admins key', () => {
    expect(adminKeys.admins()).toEqual(['admin', 'manage', 'admins']);
  });

  it('generates audit key', () => {
    expect(adminKeys.audit()).toEqual(['admin', 'manage', 'audit', {}]);
  });

  it('generates audit key with target_user_id', () => {
    expect(adminKeys.audit({ target_user_id: 'usr_001' })).toEqual([
      'admin',
      'manage',
      'audit',
      { target_user_id: 'usr_001' },
    ]);
  });

  it('generates paymentProviders key', () => {
    expect(adminKeys.paymentProviders()).toEqual(['admin', 'payment-providers']);
  });

  it('generates paymentCurrencies key', () => {
    expect(adminKeys.paymentCurrencies()).toEqual(['admin', 'payment-currencies']);
  });

  it('uses provider and ticker in an individual currency-row key', () => {
    expect(adminKeys.paymentCurrency('nowpayments', 'USDTTRC20')).toEqual([
      'admin',
      'payment-currencies',
      'nowpayments',
      'USDTTRC20',
    ]);
  });

  it('generates signupBonus key', () => {
    expect(adminKeys.signupBonus()).toEqual(['admin', 'signup-bonus']);
  });
});

describe('sign-up bonus query and mutation options', () => {
  it('loads admin settings under the sign-up bonus key', () => {
    expect(adminSignupBonusQueryOptions().queryKey).toEqual(adminKeys.signupBonus());
  });

  it('shares a mutation scope and patches the admin cache while invalidating public settings', async () => {
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const update = updateSignupBonusMutationOptions(queryClient);
    const release = releaseSignupBonusesMutationOptions(queryClient);
    const response = {
      tokens: 200,
      daily_limit: 100,
      updated_at: null,
      granted_last_24h: 7,
      granted_total: 42,
      granted_tokens_total: 21_000,
      held: 3,
    };

    expect(update.scope).toEqual(release.scope);
    await update.onSuccess(response);

    expect(queryClient.getQueryData(adminKeys.signupBonus())).toEqual(response);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: billingKeys.signupBonus() });
  });

  it('merges the release count into the current cached settings', () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(adminKeys.signupBonus(), {
      tokens: 200,
      daily_limit: 100,
      updated_at: null,
      granted_last_24h: 7,
      granted_total: 42,
      granted_tokens_total: 21_000,
      held: 3,
    });

    releaseSignupBonusesMutationOptions(queryClient).onSuccess({ released: 3, held: 0 });

    expect(queryClient.getQueryData(adminKeys.signupBonus())).toMatchObject({
      held: 0,
      tokens: 200,
    });
  });
});

describe('auditLogQueryOptions()', () => {
  it('is an infinite query options shape', () => {
    const opts = auditLogQueryOptions({});
    expect(opts).toHaveProperty('initialPageParam');
    expect(opts.initialPageParam).toBeNull();
    expect(opts).toHaveProperty('getNextPageParam');
  });

  it('getNextPageParam returns cursor when has_more is true', () => {
    const opts = auditLogQueryOptions({});
    const page = { items: [], limit: 50, has_more: true, next_cursor: 'cursor-abc' };
    expect(opts.getNextPageParam(page as never)).toBe('cursor-abc');
  });

  it('getNextPageParam returns undefined when has_more is false', () => {
    const opts = auditLogQueryOptions({});
    const page = { items: [], limit: 50, has_more: false, next_cursor: null };
    expect(opts.getNextPageParam(page as never)).toBeUndefined();
  });

  it('includes target_user_id in queryKey when set', () => {
    const opts = auditLogQueryOptions({ target_user_id: 'usr_001' });
    expect(opts.queryKey).toEqual(adminKeys.audit({ target_user_id: 'usr_001' }));
  });
});

describe('adminOrgsQueryOptions()', () => {
  it('uses cursor not offset in queryKey', () => {
    const opts = adminOrgsQueryOptions({ cursor: 'org-c1', limit: 20 });
    expect(opts.queryKey).toEqual(adminKeys.orgs({ cursor: 'org-c1', limit: 20 }));
  });
});

describe('adminPaymentsQueryOptions()', () => {
  it('uses cursor not offset in queryKey', () => {
    const opts = adminPaymentsQueryOptions({ cursor: 'pay-c1', limit: 20 });
    expect(opts.queryKey).toEqual(adminKeys.payments({ cursor: 'pay-c1', limit: 20 }));
  });
});

describe('patchAdminUserMutationOptions()', () => {
  it('onSuccess invalidates adminKeys.users()', async () => {
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const opts = patchAdminUserMutationOptions(queryClient);
    await opts.onSuccess();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: adminKeys.users() });
  });
});

describe('sendBroadcastMutationOptions()', () => {
  it('onSuccess invalidates adminKeys.audit()', async () => {
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    const opts = sendBroadcastMutationOptions(queryClient);
    await opts.onSuccess();

    expect(invalidate).toHaveBeenCalledWith({ queryKey: adminKeys.audit() });
  });

  it('mutationFn calls sendBroadcast with an idempotency key', async () => {
    const { http, HttpResponse } = await import('msw');
    const { server } = await import('../../mocks/server');

    let capturedKey: string | null = null;
    server.use(
      http.post('http://localhost:8000/v1/admin/broadcast', async ({ request }) => {
        capturedKey = request.headers.get('Idempotency-Key');
        return HttpResponse.json({ message: 'ok' });
      }),
    );

    const queryClient = new QueryClient();
    const opts = sendBroadcastMutationOptions(queryClient);
    await opts.mutationFn({ level: 'info', title: 'T', message: 'M' });

    expect(capturedKey).toBeTruthy();
    expect(typeof capturedKey).toBe('string');
  });
});

describe('adminPaymentProvidersQueryOptions()', () => {
  it('uses adminKeys.paymentProviders() as the queryKey', () => {
    const opts = adminPaymentProvidersQueryOptions();
    expect(opts.queryKey).toEqual(adminKeys.paymentProviders());
  });
});

describe('adminPaymentCurrenciesQueryOptions()', () => {
  it('uses adminKeys.paymentCurrencies() as the queryKey', () => {
    expect(adminPaymentCurrenciesQueryOptions().queryKey).toEqual(adminKeys.paymentCurrencies());
  });
});

describe('updatePaymentProviderMutationOptions()', () => {
  it('onSuccess invalidates adminKeys.paymentProviders()', async () => {
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    const opts = updatePaymentProviderMutationOptions(queryClient);
    await opts.onSuccess();

    expect(invalidate).toHaveBeenCalledWith({ queryKey: adminKeys.paymentProviders() });
  });

  it('mutationFn calls updatePaymentProvider with provider and body', async () => {
    const { http, HttpResponse } = await import('msw');
    const { server } = await import('../../mocks/server');

    let capturedBody: unknown = null;
    server.use(
      http.patch(
        'http://localhost:8000/v1/admin/payments/providers/:provider',
        async ({ request }) => {
          capturedBody = await request.json();
          return HttpResponse.json({
            provider: 'stripe',
            is_enabled: false,
            display_order: 0,
            credentials_configured: true,
          });
        },
      ),
    );

    const queryClient = new QueryClient();
    const opts = updatePaymentProviderMutationOptions(queryClient);
    await opts.mutationFn({ provider: 'stripe', body: { is_enabled: false } });

    expect(capturedBody).toEqual({ is_enabled: false });
  });
});

describe('refreshAdminPaymentCurrenciesMutationOptions()', () => {
  it('invalidates both admin and public currency catalogs on success', async () => {
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const opts = refreshAdminPaymentCurrenciesMutationOptions(queryClient);
    await opts.onSuccess();

    expect(invalidate).toHaveBeenCalledWith({ queryKey: adminKeys.paymentCurrencies() });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['billing', 'currencies'] });
  });
});

describe('setAdminCurrencySuppressedMutationOptions()', () => {
  it('patches one exact row and updates/invalidate only catalog caches', async () => {
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    const setQueryData = vi.spyOn(queryClient, 'setQueryData');
    const opts = setAdminCurrencySuppressedMutationOptions(queryClient);
    const row = {
      ticker: 'USDTTRC20',
      provider: 'nowpayments' as const,
      is_available: true,
      is_suppressed: true,
      name: null,
      network: null,
      logo_key: null,
      logo_source_url: null,
      logo_synced_at: null,
      last_seen_at: '2026-07-17T00:00:00Z',
    };
    await opts.onSuccess(row);

    expect(setQueryData).toHaveBeenCalledWith(
      adminKeys.paymentCurrency('nowpayments', 'USDTTRC20'),
      row,
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: adminKeys.paymentCurrencies() });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['billing', 'currencies'] });
  });
});
