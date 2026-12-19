import { describe, it, expect, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { QueryClient } from '@tanstack/svelte-query';
import { server } from '../../mocks/server';
import { ApiRequestError } from '$lib/api/errors';
import {
  userKeys,
  userStatsQueryOptions,
  changePasswordMutationOptions,
  logoutAllMutationOptions,
  deleteAccountMutationOptions,
  updateLocaleMutationOptions,
} from './user';
import * as userApi from '$lib/api/user';

const BASE = 'http://localhost:8000';

describe('userKeys', () => {
  it('all key is ["user"]', () => {
    expect(userKeys.all).toEqual(['user']);
  });

  it('stats key includes "stats"', () => {
    expect(userKeys.stats()).toEqual(['user', 'stats']);
  });
});

describe('userStatsQueryOptions()', () => {
  it('returns correct queryKey', () => {
    const opts = userStatsQueryOptions();
    expect(opts.queryKey).toEqual(['user', 'stats']);
  });

  it('sets staleTime to 5 minutes', () => {
    const opts = userStatsQueryOptions();
    expect(opts.staleTime).toBe(5 * 60 * 1000);
  });

  it('queryFn calls fetchUserStats', async () => {
    const mockStats = {
      total_jobs: 10,
      completed_jobs: 8,
      failed_jobs: 2,
      total_outputs: 20,
      total_uploads: 5,
      storage_used_bytes: 1024,
    };
    const spy = vi.spyOn(userApi, 'fetchUserStats').mockResolvedValue(mockStats);
    const opts = userStatsQueryOptions();
    const result = await opts.queryFn();
    expect(spy).toHaveBeenCalledOnce();
    expect(result).toEqual(mockStats);
    spy.mockRestore();
  });
});

describe('changePasswordMutationOptions()', () => {
  it('mutationFn calls changePassword with body', async () => {
    const mockResponse = { message: 'Password changed successfully' };
    const spy = vi.spyOn(userApi, 'changePassword').mockResolvedValue(mockResponse);
    const opts = changePasswordMutationOptions();
    const result = await opts.mutationFn({ current_password: 'old', new_password: 'new12345' });
    expect(spy).toHaveBeenCalledWith({ current_password: 'old', new_password: 'new12345' });
    expect(result).toEqual(mockResponse);
    spy.mockRestore();
  });
});

describe('logoutAllMutationOptions()', () => {
  it('mutationFn calls logoutAllDevices', async () => {
    const mockResponse = { message: 'All sessions revoked' };
    const spy = vi.spyOn(userApi, 'logoutAllDevices').mockResolvedValue(mockResponse);
    const opts = logoutAllMutationOptions();
    const result = await opts.mutationFn();
    expect(spy).toHaveBeenCalledOnce();
    expect(result).toEqual(mockResponse);
    spy.mockRestore();
  });
});

describe('deleteAccountMutationOptions()', () => {
  it('mutationFn calls deleteAccount', async () => {
    const mockResponse = { message: 'Account deactivated', deactivated_at: '2026-03-30T00:00:00Z' };
    const spy = vi.spyOn(userApi, 'deleteAccount').mockResolvedValue(mockResponse);
    const opts = deleteAccountMutationOptions();
    const result = await opts.mutationFn();
    expect(spy).toHaveBeenCalledOnce();
    expect(result).toEqual(mockResponse);
    spy.mockRestore();
  });
});

describe('updateLocaleMutationOptions()', () => {
  it('sends the selected locale and invalidates the user cache', async () => {
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    queryClient.setQueryData(userKeys.all, { locale: 'en' });
    let requestBody: unknown;
    server.use(
      http.patch(`${BASE}/v1/users/me`, async ({ request }) => {
        requestBody = await request.json();
        return HttpResponse.json({ locale: 'sr' });
      }),
    );

    const options = updateLocaleMutationOptions(queryClient);
    const mutation = queryClient.getMutationCache().build(queryClient, options);
    await expect(mutation.execute('sr')).resolves.toMatchObject({ locale: 'sr' });

    expect(requestBody).toEqual({ locale: 'sr' });
    expect(queryClient.getQueryState(userKeys.all)?.isInvalidated).toBe(true);
    queryClient.clear();
  });

  it('propagates a failed locale update', async () => {
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    server.use(
      http.patch(`${BASE}/v1/users/me`, () =>
        HttpResponse.json(
          { error: 'validation_error', message: 'Invalid locale', status_code: 400 },
          { status: 400 },
        ),
      ),
    );

    const options = updateLocaleMutationOptions(queryClient);
    await expect(options.mutationFn('ru')).rejects.toBeInstanceOf(ApiRequestError);
    queryClient.clear();
  });
});
