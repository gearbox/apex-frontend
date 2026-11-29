import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { get } from 'svelte/store';
import type { Component, ComponentProps } from 'svelte';
import { http, HttpResponse } from 'msw';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { makeRun } from '../../../../mocks/factories/studio';
import { runKeys } from '$lib/queries/studioRuns';
import { resetStudioRunsCapability } from '$lib/queries/studioRunsAvailability';
import { setEventStreamStatus } from '$lib/stores/eventStream';
import { clearToasts, toasts } from '$lib/stores/toasts';
import RunsPanel from './RunsPanel.svelte';

type Props = ComponentProps<typeof RunsPanel>;
type Run = ReturnType<typeof makeRun>;

let client: QueryClient;

beforeEach(() => {
  // Connected, so no polling interval competes with the requests a test counts.
  setEventStreamStatus('connected');
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } },
  });
});

afterEach(() => {
  cleanup();
  client.clear();
  clearToasts();
  resetStudioRunsCapability();
  setEventStreamStatus('disconnected');
});

const page = (items: Run[]) =>
  HttpResponse.json({ items, limit: 10, has_more: false, next_cursor: null });

const failure = () =>
  HttpResponse.json(
    { error: 'server_error', message: 'failed', status_code: 500 },
    { status: 500 },
  );

function mount(startBlocked = false) {
  const props: Props = { trackId: 't1', startBlocked, onview: vi.fn(), onretry: vi.fn() };
  return render(QueryHarness<Props>, {
    props: {
      component: RunsPanel as unknown as Component<Props>,
      componentProps: props,
      client,
    },
  });
}

describe('RunsPanel', () => {
  it('a refetch error keeps the runs and shows a retry notice', async () => {
    const finished = makeRun({ id: 'run-1', track_id: 't1', status: 'succeeded', stage: null });
    server.use(http.get(`${BASE}/v1/studio/tracks/t1/runs`, () => page([finished])));
    mount();
    await screen.findByRole('button', { name: 'View result' });

    server.use(http.get(`${BASE}/v1/studio/tracks/t1/runs`, failure));
    await client.refetchQueries({ queryKey: runKeys.runs('t1') });

    expect(await screen.findByText(/Runs could not refresh/u)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'View result' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();

    server.use(http.get(`${BASE}/v1/studio/tracks/t1/runs`, () => page([finished])));
    await fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByText(/Runs could not refresh/u)).toBeNull());
  });

  it('Cancel on a started run toasts and refetches', async () => {
    let current = makeRun({ id: 'run-1', track_id: 't1', status: 'queued', stage: null });
    let listReads = 0;
    let runReads = 0;
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t1/runs`, () => {
        listReads += 1;
        return page([current]);
      }),
      http.get(`${BASE}/v1/studio/runs/run-1`, () => {
        runReads += 1;
        return HttpResponse.json(current);
      }),
      http.post(`${BASE}/v1/studio/runs/run-1/cancel`, () => {
        // The worker picked the run up before the cancel arrived.
        current = { ...current, status: 'running', stage: 'drafting', revision: 2 };
        return HttpResponse.json(
          { error: 'run_not_cancellable', message: 'Run already started', status_code: 409 },
          { status: 409 },
        );
      }),
    );
    mount();
    const cancel = await screen.findByRole('button', { name: 'Cancel run' });
    await waitFor(() => expect(runReads).toBe(1));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    const listReadsBefore = listReads;

    await fireEvent.click(cancel);

    await waitFor(() =>
      expect(get(toasts)).toEqual([
        expect.objectContaining({ type: 'info', message: 'It has already started.' }),
      ]),
    );
    await waitFor(() => {
      expect(runReads).toBeGreaterThan(1);
      expect(listReads).toBeGreaterThan(listReadsBefore);
    });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Cancel run' })).toBeNull());
    expect(screen.getByText(/Drafting/u)).toBeTruthy();
  });

  it('a cancel 404 says the run is no longer available', async () => {
    const active = makeRun({ id: 'run-1', track_id: 't1', status: 'queued', stage: null });
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t1/runs`, () => page([active])),
      http.post(`${BASE}/v1/studio/runs/run-1/cancel`, () =>
        HttpResponse.json(
          { error: 'not_found', message: 'Run is gone', status_code: 404 },
          { status: 404 },
        ),
      ),
    );
    mount();

    await fireEvent.click(await screen.findByRole('button', { name: 'Cancel run' }));

    await waitFor(() =>
      expect(get(toasts)).toContainEqual(
        expect.objectContaining({ type: 'info', message: 'This run is no longer available.' }),
      ),
    );
  });
});
