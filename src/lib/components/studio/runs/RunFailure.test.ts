import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { Component, ComponentProps } from 'svelte';
import { http, HttpResponse } from 'msw';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { makeMemory, makeRun } from '../../../../mocks/factories/studio';
import { clearAllRunFormsForTesting, getRunForms } from '$lib/studio/runForms.svelte';
import RunFailure from './RunFailure.svelte';

type Props = ComponentProps<typeof RunFailure>;

let client: QueryClient;

beforeEach(() => {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
});

afterEach(() => {
  cleanup();
  client.clear();
  clearAllRunFormsForTesting();
});

const failedRun = (overrides: Partial<Props['run']>) =>
  makeRun({ id: 'run-1', track_id: 't1', status: 'failed', stage: null, ...overrides });

const refusal = (memoryIds: string[]) =>
  failedRun({ error_code: 'content_policy_refused', error_detail: { memory_ids: memoryIds } });

function mount(run: Props['run']) {
  const props: Props = { run, artistId: 'artist-1', forms: getRunForms('user-1', 't1') };
  const view = render(QueryHarness<Props>, {
    props: {
      component: RunFailure as unknown as Component<Props>,
      componentProps: props,
      client,
    },
  });
  return { ...view, props };
}

const memory = (id: string, title: string) => makeMemory({ id, artist_id: 'artist-1', title });

const apiError = (status: number, error: string) =>
  HttpResponse.json({ error, message: error, status_code: status }, { status });

const entry = async (text: string) => (await screen.findByText(text)).closest('li')!;

const action = (row: HTMLElement, name: string) =>
  within(row).getByRole('button', { name }) as HTMLButtonElement;

describe('failure details', () => {
  it('lyrics_invalid issues read "Section 2, line 4"', () => {
    mount(
      failedRun({
        error_code: 'lyrics_invalid',
        error_detail: { issues: [{ path: 'sections[1].lines[3]', code: 'line_too_long' }] },
      }),
    );

    expect(screen.getByRole('listitem').textContent).toContain('Section 2, line 4');
  });

  it('names the memories with Archive and Unpin', async () => {
    const patches: unknown[] = [];
    server.use(
      http.get(`${BASE}/v1/studio/memories/memory-1`, () =>
        HttpResponse.json(memory('memory-1', 'Family memory')),
      ),
      http.get(`${BASE}/v1/studio/memories/memory-2`, () =>
        HttpResponse.json(memory('memory-2', 'Second memory')),
      ),
      http.patch(`${BASE}/v1/studio/memories/memory-1`, async ({ request }) => {
        patches.push(await request.json());
        return HttpResponse.json(memory('memory-1', 'Family memory'));
      }),
    );
    const forms = getRunForms('user-1', 't1');
    forms.plan.memoryIds = ['memory-1', 'memory-2'];
    mount(refusal(['memory-1', 'memory-2']));

    const first = await entry('Family memory');
    await entry('Second memory');
    expect(screen.getByText(/They may not be the only cause\./u)).toBeTruthy();

    await fireEvent.click(action(first, 'Unpin'));
    expect(forms.plan.memoryIds).toEqual(['memory-2']);
    await fireEvent.click(action(first, 'Archive'));

    await waitFor(() => expect(within(first).getByText('Archived')).toBeTruthy());
    expect(patches).toEqual([{ status: 'archived' }]);
  });

  it('unpin edits only the accepted snapshot for this run', async () => {
    server.use(
      http.get(`${BASE}/v1/studio/memories/memory-1`, () =>
        HttpResponse.json(memory('memory-1', 'Family memory')),
      ),
      http.get(`${BASE}/v1/studio/memories/memory-2`, () =>
        HttpResponse.json(memory('memory-2', 'Second memory')),
      ),
    );
    const forms = getRunForms('user-1', 't1');
    forms.rememberAccepted('run-1', {
      kind: 'plan',
      brief: 'First request',
      memory_ids: ['memory-1', 'memory-2'],
      auto_fill: true,
    });
    forms.rememberAccepted('run-2', {
      kind: 'plan',
      brief: 'Second request',
      memory_ids: ['memory-1'],
      auto_fill: true,
    });
    mount(refusal(['memory-1', 'memory-2']));
    const first = await entry('Family memory');

    await fireEvent.click(action(first, 'Unpin'));

    expect(forms.restoreForRun({ id: 'run-1', kind: 'plan' })?.memory_ids).toEqual(['memory-2']);
    expect(forms.restoreForRun({ id: 'run-2', kind: 'plan' })?.memory_ids).toEqual(['memory-1']);
  });

  it('a 404 memory shows "A deleted entry"', async () => {
    server.use(
      http.get(`${BASE}/v1/studio/memories/gone`, () => apiError(404, 'memory_not_found')),
    );
    mount(refusal(['gone']));

    const row = await entry('A deleted entry');
    expect(within(row).queryByRole('button', { name: 'Retry' })).toBeNull();
    // There is nothing left to archive.
    expect(within(row).queryByRole('button', { name: 'Archive' })).toBeNull();
    expect(action(row, 'Unpin')).toBeTruthy();
  });

  it('a network error on a memory is retryable, not "deleted"', async () => {
    let reads = 0;
    server.use(
      http.get(`${BASE}/v1/studio/memories/memory-1`, () => {
        reads += 1;
        return reads === 1
          ? HttpResponse.error()
          : HttpResponse.json(memory('memory-1', 'Family memory'));
      }),
      http.get(`${BASE}/v1/studio/memories/memory-2`, () => apiError(500, 'server_error')),
    );
    mount(refusal(['memory-1']));

    const row = await entry("Couldn't load this entry");
    expect(screen.queryByText('A deleted entry')).toBeNull();
    await fireEvent.click(action(row, 'Retry'));

    expect(await screen.findByText('Family memory')).toBeTruthy();
    expect(screen.queryByText("Couldn't load this entry")).toBeNull();
    expect(reads).toBe(2);
  });

  it('a server error on a memory is retryable too', async () => {
    server.use(
      http.get(`${BASE}/v1/studio/memories/memory-1`, () => apiError(500, 'server_error')),
    );
    mount(refusal(['memory-1']));

    const row = await entry("Couldn't load this entry");
    expect(action(row, 'Retry').disabled).toBe(false);
    expect(screen.queryByText('A deleted entry')).toBeNull();
  });

  it('a failed archive shows an error and keeps the action', async () => {
    let writes = 0;
    server.use(
      http.get(`${BASE}/v1/studio/memories/memory-1`, () =>
        HttpResponse.json(memory('memory-1', 'Family memory')),
      ),
      http.patch(`${BASE}/v1/studio/memories/memory-1`, () => {
        writes += 1;
        return writes === 1
          ? apiError(500, 'server_error')
          : HttpResponse.json(memory('memory-1', 'Family memory'));
      }),
    );
    mount(refusal(['memory-1']));
    const row = await entry('Family memory');

    await fireEvent.click(action(row, 'Archive'));

    await waitFor(() =>
      expect(within(row).getByRole('alert').textContent?.trim()).toBe(
        "Couldn't archive. Try again.",
      ),
    );
    await waitFor(() => expect(action(row, 'Archive').disabled).toBe(false));
    await fireEvent.click(action(row, 'Archive'));

    await waitFor(() => expect(within(row).getByText('Archived')).toBeTruthy());
    expect(within(row).queryByRole('alert')).toBeNull();
  });
});
