import { afterEach, describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { cleanup, render, screen, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import QueryHarness from '../../../tests/QueryHarness.svelte';
import { server } from '../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../mocks/config';
import UserStats from './UserStats.svelte';

function mountStats() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(QueryHarness, {
    props: { component: UserStats as Component<object>, componentProps: {}, client },
  });
}

afterEach(() => cleanup());

describe('UserStats', () => {
  it('keeps the Usage region named in loading and loaded states', async () => {
    let requestStarted!: () => void;
    let releaseResponse!: () => void;
    const started = new Promise<void>((resolve) => {
      requestStarted = resolve;
    });
    const responseReleased = new Promise<void>((resolve) => {
      releaseResponse = resolve;
    });

    server.use(
      http.get(`${BASE}/v1/users/me/stats`, async () => {
        requestStarted();
        await responseReleased;
        return HttpResponse.json({
          total_jobs: 42,
          completed_jobs: 38,
          failed_jobs: 4,
          total_outputs: 76,
          total_uploads: 12,
          storage_used_bytes: 157_286_400,
        });
      }),
    );

    mountStats();
    await started;
    const loadingRegion = screen.getByRole('region', { name: 'Usage' });
    expect(loadingRegion.querySelectorAll('.stat-card.skeleton')).toHaveLength(6);

    releaseResponse();
    await waitFor(() => {
      const loadedRegion = screen.getByRole('region', { name: 'Usage' });
      expect(loadedRegion.querySelector('.stat-card.skeleton')).toBeNull();
      expect(screen.getByText('Total Jobs', { exact: true })).toBeTruthy();
    });
  });
});
