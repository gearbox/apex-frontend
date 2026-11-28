import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import { get } from 'svelte/store';
import type { components } from '$lib/api/types';
import { server } from '../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../mocks/config';
import { resetStudioRunsCapability, studioRunsAvailable } from './studioRunsAvailability';
import { studioKeys } from './studio';
import {
  runKeys,
  runQueryOptions,
  submitRunMutationOptions,
  trackRunsInfiniteQueryOptions,
  upsertRunFromEvent,
} from './studioRuns';

type Run = components['schemas']['RunOut'];

function run(overrides: Partial<Run> = {}): Run {
  return {
    id: 'run-1',
    track_id: 'track-1',
    kind: 'plan',
    status: 'running',
    stage: 'drafting',
    revision: 3,
    price_tokens: 4,
    model_key: 'model',
    result_plan_version_id: null,
    result_lyrics_version_id: null,
    warnings: [],
    memory_ids_used: [],
    error_code: null,
    error_detail: null,
    llm_calls: 1,
    created_at: '2026-11-28T00:00:00Z',
    started_at: null,
    finished_at: null,
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  resetStudioRunsCapability();
});

describe('planner run cache reconciliation', () => {
  it('applies only strictly newer event revisions to details and list pages', () => {
    const qc = new QueryClient();
    const original = run();
    const listKey = runKeys.runs('track-1');
    qc.setQueryData(runKeys.run('run-1'), original);
    qc.setQueryData(listKey, {
      pages: [{ items: [original], limit: 10, has_more: false, next_cursor: null }],
      pageParams: [null],
    });
    const stale = upsertRunFromEvent(qc, {
      run_id: 'run-1',
      track_id: 'track-1',
      kind: 'plan',
      status: 'queued',
      stage: null,
      revision: 3,
      error_code: null,
    });
    expect(stale).toBe('stale');
    expect(qc.getQueryData<Run>(runKeys.run('run-1'))?.status).toBe('running');
    const applied = upsertRunFromEvent(qc, {
      run_id: 'run-1',
      track_id: 'track-1',
      kind: 'plan',
      status: 'succeeded',
      stage: 'saving',
      revision: 4,
      error_code: null,
    });
    expect(applied).toBe('applied');
    expect(qc.getQueryData<Run>(runKeys.run('run-1'))).toMatchObject({
      status: 'succeeded',
      revision: 4,
    });
    expect(
      qc.getQueryData<{ pages: Array<{ items: Run[] }> }>(listKey)?.pages[0]?.items[0],
    ).toMatchObject({ status: 'succeeded', revision: 4, result_plan_version_id: null });
    qc.clear();
  });

  it('does not replace a cached detail with a REST response at the same revision', async () => {
    const qc = new QueryClient();
    const cached = run({ revision: 4, status: 'running', stage: 'validating' });
    qc.setQueryData(runKeys.run('run-1'), cached);
    server.use(
      http.get(`${BASE}/v1/studio/runs/run-1`, () =>
        HttpResponse.json(run({ revision: 4, status: 'queued', stage: null })),
      ),
    );
    const options = runQueryOptions(qc, 'run-1', { pollWhenActive: () => false });
    await expect(options.queryFn()).resolves.toMatchObject({
      revision: 4,
      status: 'running',
      stage: 'validating',
    });
    expect(qc.getQueryData<Run>(runKeys.run('run-1'))).toMatchObject({
      revision: 4,
      status: 'running',
      stage: 'validating',
    });
    qc.clear();
  });

  it('invalidates an unknown run list and adds a newer REST result without replacing pages', () => {
    const qc = new QueryClient();
    const listKey = runKeys.runs('track-1');
    const first = run({ id: 'first', revision: 1 });
    const original = {
      pages: [
        { items: [first], limit: 10, has_more: true, next_cursor: 'next' },
        { items: [], limit: 10, has_more: false, next_cursor: null },
      ],
      pageParams: [null, 'next'],
    };
    qc.setQueryData(listKey, original);
    const invalidate = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    expect(
      upsertRunFromEvent(qc, {
        run_id: 'unknown',
        track_id: 'track-1',
        kind: 'lyrics',
        status: 'queued',
        stage: null,
        revision: 1,
        error_code: null,
      }),
    ).toBe('unknown');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: listKey });
    const incoming = run({ id: 'new-run', revision: 1, status: 'queued', kind: 'lyrics' });
    submitRunMutationOptions(qc, 'track-1').onSuccess(incoming);
    expect(qc.getQueryData<typeof original>(listKey)?.pages).toEqual([
      { ...original.pages[0], items: [incoming, first] },
      original.pages[1],
    ]);
    qc.clear();
  });

  it('invalidates only the successful result kind and exposes canonical run keys', () => {
    const qc = new QueryClient();
    expect(runKeys.run('r1')).toEqual(studioKeys.run('r1'));
    qc.setQueryData(runKeys.run('run-1'), run());
    const invalidate = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    upsertRunFromEvent(qc, {
      run_id: 'run-1',
      track_id: 'track-1',
      kind: 'lyrics',
      status: 'succeeded',
      stage: null,
      revision: 4,
      error_code: null,
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: runKeys.run('run-1'), exact: true });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: studioKeys.versions('track-1', 'lyrics') });
    qc.clear();
  });

  it('sends the idempotency key with the unchanged request payload and accepts 202', async () => {
    const body = { kind: 'plan' as const, brief: 'A brief', memory_ids: ['m1'], auto_fill: false };
    const received: Array<{ key: string | null; body: unknown }> = [];
    server.use(
      http.post(`${BASE}/v1/studio/tracks/t1/runs`, async ({ request }) => {
        received.push({ key: request.headers.get('Idempotency-Key'), body: await request.json() });
        return HttpResponse.json(run({ status: 'queued', kind: 'plan' }), { status: 202 });
      }),
    );
    const options = submitRunMutationOptions(new QueryClient(), 't1');
    const result = await options.mutationFn({ key: 'stable-key', body });
    expect(result.status).toBe('queued');
    expect(received).toEqual([{ key: 'stable-key', body }]);
    expect(options.scope?.id).toBe('studio.track.t1');
  });

  it('marks the session capability unavailable after the runs probe returns 404', async () => {
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t1/runs`, () =>
        HttpResponse.json(
          { error: 'not_found', message: 'Unavailable', status_code: 404 },
          { status: 404 },
        ),
      ),
    );
    const options = trackRunsInfiniteQueryOptions('t1');
    await expect(options.queryFn({ pageParam: null })).rejects.toMatchObject({ status_code: 404 });
    expect(get(studioRunsAvailable)).toBe(false);
  });
});
