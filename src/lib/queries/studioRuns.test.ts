import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryObserver } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import { get } from 'svelte/store';
import type { components } from '$lib/api/types';
import { onRunFinished, type FinishedRun } from '$lib/studio/runTransitions';
import { server } from '../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../mocks/config';
import {
  markRunsAvailable,
  resetStudioRunsCapability,
  studioRunsAvailable,
} from './studioRunsAvailability';
import { studioKeys } from './studio';
import {
  runKeys,
  cancelRunMutationOptions,
  runQueryOptions,
  refetchActiveRuns,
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
    result_storyboard_id: null,
    result_text: null,
    warnings: [],
    memory_ids_used: [],
    cast_member_ids_used: [],
    error_code: null,
    error_detail: null,
    llm_calls: 1,
    created_at: '2026-11-28T00:00:00Z',
    started_at: null,
    finished_at: null,
    ...overrides,
  };
}

const unsubscribers: Array<() => void> = [];

afterEach(() => {
  vi.restoreAllMocks();
  resetStudioRunsCapability();
  for (const unsubscribe of unsubscribers.splice(0)) unsubscribe();
});

function watchFinishedRuns() {
  const listener = vi.fn<(finished: FinishedRun) => void>();
  unsubscribers.push(onRunFinished(listener));
  return listener;
}

type Frame = Parameters<typeof upsertRunFromEvent>[1];

function frame(overrides: Partial<Frame> = {}): Frame {
  return {
    run_id: 'run-1',
    track_id: 'track-1',
    kind: 'plan',
    status: 'running',
    stage: 'drafting',
    revision: 4,
    error_code: null,
    ...overrides,
  };
}

function serveRun(value: Run): void {
  server.use(http.get(`${BASE}/v1/studio/runs/${value.id}`, () => HttpResponse.json(value)));
}

function serveRunsPage(items: Run[]): void {
  server.use(
    http.get(`${BASE}/v1/studio/tracks/track-1/runs`, () =>
      HttpResponse.json({ items, limit: 10, has_more: false, next_cursor: null }),
    ),
  );
}

function fetchRun(qc: QueryClient, id: string) {
  return qc.fetchQuery(runQueryOptions(qc, id, { pollWhenActive: () => false }));
}

function seedList(qc: QueryClient, items: Run[]): void {
  qc.setQueryData(runKeys.runs('track-1'), {
    pages: [{ items, limit: 10, has_more: false, next_cursor: null }],
    pageParams: [null],
  });
}

function listItems(qc: QueryClient): Run[] | undefined {
  return qc.getQueryData<{ pages: Array<{ items: Run[] }> }>(runKeys.runs('track-1'))?.pages[0]
    ?.items;
}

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

  it('hydrates an equal-revision REST snapshot over an event-patched cache', async () => {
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
      status: 'queued',
      stage: null,
    });
    expect(qc.getQueryData<Run>(runKeys.run('run-1'))).toMatchObject({
      revision: 4,
      status: 'queued',
      stage: null,
    });
    qc.clear();
  });

  it("hydrates result ids, warnings and error_detail at the event's revision", async () => {
    const qc = new QueryClient();
    qc.setQueryData(runKeys.run('run-1'), run());
    qc.setQueryData(runKeys.run('run-2'), run({ id: 'run-2' }));
    upsertRunFromEvent(qc, frame({ status: 'succeeded', stage: null, revision: 4 }));
    upsertRunFromEvent(
      qc,
      frame({
        run_id: 'run-2',
        status: 'failed',
        stage: null,
        revision: 4,
        error_code: 'content_policy_refused',
      }),
    );
    const succeeded = run({
      status: 'succeeded',
      stage: null,
      revision: 4,
      result_plan_version_id: 'plan-v9',
      warnings: [{ code: 'parent_version_replaced', path: null, count: null }],
    });
    const failed = run({
      id: 'run-2',
      status: 'failed',
      stage: null,
      revision: 4,
      error_code: 'content_policy_refused',
      error_detail: { memory_ids: ['memory-1'] },
    });
    serveRun(succeeded);
    serveRun(failed);

    await expect(fetchRun(qc, 'run-1')).resolves.toEqual(succeeded);
    await expect(fetchRun(qc, 'run-2')).resolves.toEqual(failed);
    expect(qc.getQueryData(runKeys.run('run-1'))).toEqual(succeeded);
    expect(qc.getQueryData(runKeys.run('run-2'))).toEqual(failed);
    qc.clear();
  });

  it('still rejects an older REST snapshot', async () => {
    const qc = new QueryClient();
    const cached = run({ revision: 4, status: 'succeeded', stage: null });
    qc.setQueryData(runKeys.run('run-1'), cached);
    seedList(qc, [cached]);
    serveRun(run({ revision: 3, status: 'running' }));

    await expect(fetchRun(qc, 'run-1')).resolves.toEqual(cached);
    expect(qc.getQueryData(runKeys.run('run-1'))).toEqual(cached);
    expect(listItems(qc)).toEqual([cached]);
    qc.clear();
  });

  it('the list item is hydrated the same way', async () => {
    const qc = new QueryClient();
    qc.setQueryData(runKeys.run('run-1'), run());
    seedList(qc, [run()]);
    upsertRunFromEvent(qc, frame({ status: 'succeeded', stage: null, revision: 4 }));
    const complete = run({
      status: 'succeeded',
      stage: null,
      revision: 4,
      result_plan_version_id: 'plan-v9',
    });
    serveRun(complete);

    await fetchRun(qc, 'run-1');
    expect(listItems(qc)).toEqual([complete]);
    qc.clear();
  });

  it('submit and cancel responses hydrate a list item at the same revision', () => {
    const qc = new QueryClient();
    seedList(qc, [run({ revision: 4, status: 'cancelled' })]);
    const complete = run({ revision: 4, status: 'cancelled', finished_at: '2026-11-28T00:01:00Z' });

    submitRunMutationOptions(qc, 'track-1').onSuccess(complete);

    expect(listItems(qc)).toEqual([complete]);
    qc.clear();
  });

  it('a runs page older than the cache never rolls a run back', async () => {
    const qc = new QueryClient();
    const newest = run({ revision: 5, status: 'succeeded', stage: null });
    qc.setQueryData(runKeys.run('run-1'), newest);
    seedList(qc, [newest]);
    serveRunsPage([run({ revision: 4, status: 'running' })]);

    const page = await trackRunsInfiniteQueryOptions(qc, 'track-1').queryFn({ pageParam: null });

    expect(page.items).toEqual([newest]);
    expect(qc.getQueryData(runKeys.run('run-1'))).toEqual(newest);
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
    const options = trackRunsInfiniteQueryOptions(new QueryClient(), 't1');
    await expect(options.queryFn({ pageParam: null })).rejects.toMatchObject({ status_code: 404 });
    expect(get(studioRunsAvailable)).toBe(false);
  });

  it('a submit 404 plan_version_not_found keeps runs available', async () => {
    markRunsAvailable();
    server.use(
      http.post(`${BASE}/v1/studio/tracks/t1/runs`, () =>
        HttpResponse.json(
          { error: 'plan_version_not_found', message: 'missing', status_code: 404 },
          { status: 404 },
        ),
      ),
    );
    const options = submitRunMutationOptions(new QueryClient(), 't1');

    await expect(
      options.mutationFn({
        key: 'key',
        body: {
          kind: 'lyrics',
          plan_version_id: 'deleted-plan',
          brief: 'A song',
          avoid_words: [],
          memory_ids: [],
          auto_fill: false,
        },
      }),
    ).rejects.toMatchObject({ error: 'plan_version_not_found', status_code: 404 });
    expect(get(studioRunsAvailable)).toBe(true);
  });

  it('a submit 404 not_found turns runs off', async () => {
    markRunsAvailable();
    server.use(
      http.post(`${BASE}/v1/studio/tracks/t1/runs`, () =>
        HttpResponse.json(
          { error: 'not_found', message: 'Unavailable', status_code: 404 },
          { status: 404 },
        ),
      ),
    );
    const options = submitRunMutationOptions(new QueryClient(), 't1');

    await expect(
      options.mutationFn({
        key: 'key',
        body: { kind: 'plan', brief: 'A song', memory_ids: [], auto_fill: false },
      }),
    ).rejects.toMatchObject({ error: 'not_found', status_code: 404 });
    expect(get(studioRunsAvailable)).toBe(false);
  });

  it('a cancel 404 never turns runs off and re-probes the list', async () => {
    markRunsAvailable();
    server.use(
      http.post(`${BASE}/v1/studio/runs/run-1/cancel`, () =>
        HttpResponse.json(
          { error: 'not_found', message: 'Run is gone', status_code: 404 },
          { status: 404 },
        ),
      ),
    );
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    const options = cancelRunMutationOptions(qc, 'track-1');

    await expect(options.mutationFn({ runId: 'run-1' })).rejects.toMatchObject({
      error: 'not_found',
      status_code: 404,
    });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: runKeys.runs('track-1') });
    expect(get(studioRunsAvailable)).toBe(true);
    qc.clear();
  });

  it('a runs-list 404 with another code is an ordinary error', async () => {
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t1/runs`, () =>
        HttpResponse.json(
          { error: 'track_not_found', message: 'missing', status_code: 404 },
          { status: 404 },
        ),
      ),
    );
    const options = trackRunsInfiniteQueryOptions(new QueryClient(), 't1');

    await expect(options.queryFn({ pageParam: null })).rejects.toMatchObject({
      error: 'track_not_found',
      status_code: 404,
    });
    expect(get(studioRunsAvailable)).toBeNull();
  });

  it("a succeeded event for an uncached run refreshes that kind's version list", () => {
    const qc = new QueryClient();
    const key = studioKeys.versions('track-1', 'lyrics');
    qc.setQueryData(key, { pages: [], pageParams: [] });

    expect(
      upsertRunFromEvent(
        qc,
        frame({ run_id: 'from-another-tab', kind: 'lyrics', status: 'succeeded', revision: 1 }),
      ),
    ).toBe('unknown');
    expect(qc.getQueryState(key)?.isInvalidated).toBe(true);
    qc.clear();
  });

  it('a revise_lyrics success refreshes lyrics versions and a plan success refreshes plan versions', () => {
    const qc = new QueryClient();
    const planKey = studioKeys.versions('track-1', 'plan');
    const lyricsKey = studioKeys.versions('track-1', 'lyrics');
    qc.setQueryData(planKey, { pages: [], pageParams: [] });
    qc.setQueryData(lyricsKey, { pages: [], pageParams: [] });

    upsertRunFromEvent(
      qc,
      frame({ run_id: 'revise', kind: 'revise_lyrics', status: 'succeeded', revision: 1 }),
    );
    expect(qc.getQueryState(lyricsKey)?.isInvalidated).toBe(true);
    expect(qc.getQueryState(planKey)?.isInvalidated).toBe(false);
    qc.getQueryCache().find({ queryKey: lyricsKey })?.setState({ dataUpdatedAt: Date.now() });
    upsertRunFromEvent(
      qc,
      frame({ run_id: 'plan', kind: 'plan', status: 'succeeded', revision: 1 }),
    );
    expect(qc.getQueryState(planKey)?.isInvalidated).toBe(true);
    qc.clear();
  });

  it('failed or cancelled events do not touch version lists', () => {
    const qc = new QueryClient();
    const key = studioKeys.versions('track-1', 'lyrics');
    qc.setQueryData(key, { pages: [], pageParams: [] });

    upsertRunFromEvent(qc, frame({ status: 'failed', revision: 1 }));
    upsertRunFromEvent(qc, frame({ run_id: 'cancelled', status: 'cancelled', revision: 1 }));

    expect(qc.getQueryState(key)?.isInvalidated).toBe(false);
    qc.clear();
  });
});

describe('finished-run detection', () => {
  it('notifies once when a cached active run becomes terminal via REST', async () => {
    const qc = new QueryClient();
    const finished = watchFinishedRuns();
    qc.setQueryData(runKeys.run('run-1'), run());
    seedList(qc, [run()]);
    serveRun(
      run({ status: 'succeeded', stage: null, revision: 4, finished_at: '2026-11-28T00:01:00Z' }),
    );

    await fetchRun(qc, 'run-1');
    await fetchRun(qc, 'run-1');

    expect(finished).toHaveBeenCalledTimes(1);
    expect(finished).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'run-1',
        status: 'succeeded',
        finished_at: '2026-11-28T00:01:00Z',
      }),
    );
    qc.clear();
  });

  it('notifies for a run that was cached as active only in a track list', async () => {
    const qc = new QueryClient();
    const finished = watchFinishedRuns();
    seedList(qc, [run()]);
    serveRun(run({ status: 'failed', stage: null, revision: 5 }));

    await fetchRun(qc, 'run-1');

    expect(finished).toHaveBeenCalledTimes(1);
    qc.clear();
  });

  it('notifies when a runs page shows that a cached active run finished', async () => {
    const qc = new QueryClient();
    const finished = watchFinishedRuns();
    seedList(qc, [run()]);
    serveRunsPage([run({ status: 'succeeded', stage: null, revision: 4 })]);

    await qc.fetchInfiniteQuery(trackRunsInfiniteQueryOptions(qc, 'track-1'));

    expect(finished).toHaveBeenCalledTimes(1);
    qc.clear();
  });

  it('does not notify for a run first seen terminal', async () => {
    const qc = new QueryClient();
    const finished = watchFinishedRuns();
    const old = run({ status: 'succeeded', stage: null, revision: 9 });
    serveRun(old);
    serveRunsPage([old, run({ id: 'run-2', status: 'failed', stage: null })]);

    await fetchRun(qc, 'run-1');
    await qc.fetchInfiniteQuery(trackRunsInfiniteQueryOptions(qc, 'track-1'));
    await fetchRun(qc, 'run-1');
    submitRunMutationOptions(qc, 'track-1').onSuccess(old);

    expect(finished).not.toHaveBeenCalled();
    qc.clear();
  });

  it('notifies for a terminal event of an unknown run', () => {
    const qc = new QueryClient();
    const finished = watchFinishedRuns();

    expect(upsertRunFromEvent(qc, frame({ status: 'running', revision: 2 }))).toBe('unknown');
    expect(finished).not.toHaveBeenCalled();
    expect(upsertRunFromEvent(qc, frame({ status: 'succeeded', revision: 3 }))).toBe('unknown');

    expect(finished).toHaveBeenCalledTimes(1);
    expect(finished).toHaveBeenCalledWith({
      id: 'run-1',
      track_id: 'track-1',
      kind: 'plan',
      status: 'succeeded',
    });
    qc.clear();
  });

  it('the same-revision event after a REST transition does not notify again', async () => {
    const qc = new QueryClient();
    const finished = watchFinishedRuns();
    seedList(qc, [run({ revision: 4 })]);
    serveRun(run({ status: 'succeeded', stage: null, revision: 5 }));

    await fetchRun(qc, 'run-1');
    const result = upsertRunFromEvent(qc, frame({ status: 'succeeded', stage: null, revision: 5 }));

    expect(result).toBe('stale');
    expect(finished).toHaveBeenCalledTimes(1);
    qc.clear();
  });

  it('a throwing listener does not break cache reconciliation', () => {
    const qc = new QueryClient();
    unsubscribers.push(
      onRunFinished(() => {
        throw new Error('toast failed');
      }),
    );
    const finished = watchFinishedRuns();
    qc.setQueryData(runKeys.run('run-1'), run());

    expect(upsertRunFromEvent(qc, frame({ status: 'succeeded', revision: 4 }))).toBe('applied');
    expect(finished).toHaveBeenCalledTimes(1);
    qc.clear();
  });
});

describe('active run polling', () => {
  afterEach(() => vi.useRealTimers());

  it('polls every 3 s when disconnected, stops when terminal or connected', async () => {
    // Only the interval is faked: MSW and the fetch stack keep their real timeouts.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const qc = new QueryClient();
    let connected = false;
    let status: Run['status'] = 'running';
    let reads = 0;
    server.use(
      http.get(`${BASE}/v1/studio/runs/run-1`, () => {
        reads += 1;
        return HttpResponse.json(run({ status, revision: 3 + reads }));
      }),
    );
    const options = runQueryOptions(qc, 'run-1', { pollWhenActive: () => !connected });
    const observer = new QueryObserver(qc, options);
    const unsubscribe = observer.subscribe(() => undefined);
    const settled = async (count: number) => {
      await vi.waitFor(() => {
        expect(reads).toBe(count);
        expect(qc.isFetching()).toBe(0);
      });
    };

    await settled(1);
    expect(options.refetchInterval()).toBe(3000);
    await vi.advanceTimersByTimeAsync(3000);
    await settled(2);

    connected = true;
    expect(options.refetchInterval()).toBe(false);
    // The already scheduled tick runs once; its result is what stops the interval.
    await vi.advanceTimersByTimeAsync(3000);
    await settled(3);
    await vi.advanceTimersByTimeAsync(9000);
    await settled(3);

    connected = false;
    status = 'succeeded';
    await observer.refetch();
    await settled(4);
    expect(options.refetchInterval()).toBe(false);
    await vi.advanceTimersByTimeAsync(9000);
    await settled(4);

    unsubscribe();
    qc.clear();
  });

  it('an unobserved active run is still reconciled after the default gc window', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const qc = new QueryClient({
      defaultOptions: { queries: { gcTime: 5 * 60_000, retry: false } },
    });
    let reads = 0;
    server.use(
      http.get(`${BASE}/v1/studio/tracks/track-1/runs`, () =>
        HttpResponse.json({
          items: [run()],
          limit: 10,
          has_more: false,
          next_cursor: null,
        }),
      ),
      http.get(`${BASE}/v1/studio/runs/run-1`, () => {
        reads++;
        return HttpResponse.json(run({ status: 'succeeded', stage: null, revision: 4 }));
      }),
    );
    try {
      await qc.fetchInfiniteQuery(trackRunsInfiniteQueryOptions(qc, 'track-1'));
      await vi.advanceTimersByTimeAsync(6 * 60_000);
      expect(qc.getQueryData(runKeys.runs('track-1'))).toBeTruthy();

      await refetchActiveRuns(qc);

      expect(reads).toBe(1);
      expect(qc.getQueryData<Run>(runKeys.run('run-1'))?.status).toBe('succeeded');
    } finally {
      qc.clear();
      vi.useRealTimers();
    }
  });
});
