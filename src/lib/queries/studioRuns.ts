import type { InfiniteData, QueryClient } from '@tanstack/svelte-query';
import apiClient from '$lib/api/client';
import { ApiRequestError, parseApiError } from '$lib/api/errors';
import type { components } from '$lib/api/types';
import type { StudioRunUpdatedPayload } from '$lib/api/events';
import { notifyRunFinished } from '$lib/studio/runTransitions';
import { studioKeys, studioScopes } from './studio';
import { isRunsFeatureOff, markRunsAvailable, markRunsUnavailable } from './studioRunsAvailability';
export { studioRunsAvailable } from './studioRunsAvailability';

type Run = components['schemas']['RunOut'];
type RunPage = components['schemas']['CursorPage_src.api.schemas.studio_runs.RunOut_'];
type RunListData = InfiniteData<RunPage>;
type RunRequest =
  | components['schemas']['PlanRunRequest']
  | components['schemas']['LyricsRunRequest']
  | components['schemas']['ReviseLyricsRunRequest'];

export const runKeys = {
  all: [...studioKeys.all, 'run'] as const,
  run: studioKeys.run,
  runs: studioKeys.runs,
};

function isNotFound(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status_code === 404;
}

function isTerminal(status: Run['status']): boolean {
  return status === 'succeeded' || status === 'failed' || status === 'cancelled';
}

function isActive(status: Run['status']): boolean {
  return status === 'queued' || status === 'running';
}

/**
 * An event frame carries only status, stage, revision and error code, so it adds something only
 * at a strictly newer revision. A REST run is the complete state of its revision, so at the known
 * revision it replaces an event-patched copy.
 */
type RunSource = 'event' | 'rest';

function supersedes(revision: number, known: number, source: RunSource): boolean {
  return source === 'rest' ? revision >= known : revision > known;
}

function mergeIntoPages(
  data: RunListData | undefined,
  incoming: Pick<Run, 'id' | 'revision'> & Partial<Run>,
  source: RunSource,
): RunListData | undefined {
  if (!data) return data;
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.map((item) =>
        item.id === incoming.id && supersedes(incoming.revision, item.revision, source)
          ? { ...item, ...incoming }
          : item,
      ),
    })),
  };
}

/** What this tab knows about a run. A writer reads it before it writes, never after. */
function knownRun(queryClient: QueryClient, trackId: string, runId: string) {
  const detail = queryClient.getQueryData<Run>(runKeys.run(runId));
  const listed = queryClient
    .getQueryData<RunListData>(runKeys.runs(trackId))
    ?.pages.flatMap((page) => page.items)
    .find((run) => run.id === runId);
  return {
    detail,
    listed,
    revision: Math.max(detail?.revision ?? 0, listed?.revision ?? 0),
    newest: listed && listed.revision > (detail?.revision ?? 0) ? listed : (detail ?? listed),
    wasActive: [detail, listed].some((run) => run !== undefined && isActive(run.status)),
  };
}

function invalidateResultVersions(
  queryClient: QueryClient,
  trackId: string,
  kind: Run['kind'],
): void {
  void queryClient.invalidateQueries({
    queryKey: studioKeys.versions(trackId, kind === 'plan' ? 'plan' : 'lyrics'),
  });
}

/** The server keeps the run and clears its result id; re-read every cached run that names it. */
export function invalidateRunsForDeletedVersion(
  queryClient: QueryClient,
  trackId: string,
  versionId: string,
): void {
  void queryClient.invalidateQueries({ queryKey: runKeys.runs(trackId) });
  void queryClient.invalidateQueries({
    predicate: (query) => {
      if (query.queryKey[0] !== studioKeys.all[0] || query.queryKey[1] !== 'run') return false;
      const run = query.state.data as Run | undefined;
      return (
        run?.track_id === trackId &&
        (run.result_plan_version_id === versionId || run.result_lyrics_version_id === versionId)
      );
    },
  });
}

/**
 * The single writer for REST runs: a run read, a submit or cancel response, or an item of a runs
 * page. For a page item the page itself becomes the list cache, so only a cached detail is
 * written here, and the caller keeps the returned run in the page.
 */
function upsertRunFromRest(
  queryClient: QueryClient,
  incoming: Run,
  from: 'run' | 'runs-page' = 'run',
): Run {
  const known = knownRun(queryClient, incoming.track_id, incoming.id);
  const accepted = supersedes(incoming.revision, known.revision, 'rest');
  const effective = accepted ? incoming : (known.newest ?? incoming);
  const advanced = !known.detail || incoming.revision > known.detail.revision;
  const finished = known.wasActive && isTerminal(effective.status);

  const writeDetail = known.detail
    ? supersedes(incoming.revision, known.detail.revision, 'rest')
    : from === 'run';
  if (writeDetail) queryClient.setQueryData(runKeys.run(incoming.id), effective);

  if (from === 'run') {
    const listKey = runKeys.runs(incoming.track_id);
    if (known.listed) {
      // A rejected response may still bring a lagging list item up to the newest cached run.
      queryClient.setQueryData<RunListData>(listKey, (old) =>
        mergeIntoPages(old, effective, accepted ? 'rest' : 'event'),
      );
    } else {
      void queryClient.invalidateQueries({ queryKey: listKey });
    }
  }

  if ((finished || (from === 'run' && advanced)) && effective.status === 'succeeded') {
    invalidateResultVersions(queryClient, effective.track_id, effective.kind);
  }
  // Only a run this tab saw working has finished; one first read as terminal is history.
  if (finished) notifyRunFinished(effective);
  return effective;
}

/** Apply only the small revisioned event frame; result fields always come from REST. */
export function upsertRunFromEvent(
  queryClient: QueryClient,
  payload: StudioRunUpdatedPayload,
): 'applied' | 'stale' | 'unknown' {
  const key = runKeys.run(payload.run_id);
  const listKey = runKeys.runs(payload.track_id);
  const known = knownRun(queryClient, payload.track_id, payload.run_id);
  if (!supersedes(payload.revision, known.revision, 'event')) return 'stale';
  const patch = {
    status: payload.status,
    stage: payload.stage,
    revision: payload.revision,
    error_code: payload.error_code,
  };
  if (known.detail) queryClient.setQueryData(key, { ...known.detail, ...patch });
  if (known.listed) {
    queryClient.setQueryData<RunListData>(listKey, (old) =>
      mergeIntoPages(old, { id: payload.run_id, ...patch }, 'event'),
    );
  }
  const result = known.detail || known.listed ? 'applied' : 'unknown';
  if (result === 'unknown') {
    void queryClient.invalidateQueries({ queryKey: listKey });
  } else if (isTerminal(payload.status)) {
    void queryClient.invalidateQueries({ queryKey: key, exact: true });
  }
  if (payload.status === 'succeeded') {
    invalidateResultVersions(queryClient, payload.track_id, payload.kind);
  }
  // A terminal frame is a live transition by definition, even for a run this tab never cached.
  if (isTerminal(payload.status)) {
    notifyRunFinished({
      id: payload.run_id,
      track_id: payload.track_id,
      kind: payload.kind,
      status: payload.status,
    });
  }
  return result;
}

function prependOrMerge(queryClient: QueryClient, run: Run): void {
  const key = runKeys.runs(run.track_id);
  queryClient.setQueryData<RunListData>(key, (old) => {
    if (!old || old.pages.length === 0) return old;
    let found = false;
    const pages = old.pages.map((page) => ({
      ...page,
      items: page.items.map((item) => {
        if (item.id !== run.id) return item;
        found = true;
        return supersedes(run.revision, item.revision, 'rest') ? { ...item, ...run } : item;
      }),
    }));
    if (!found) {
      const first = pages[0];
      if (first) pages[0] = { ...first, items: [run, ...first.items].slice(0, 10) };
    }
    return { ...old, pages };
  });
}

export function runQueryOptions(
  queryClient: QueryClient,
  runId: string,
  opts: { pollWhenActive: () => boolean },
) {
  return {
    queryKey: runKeys.run(runId),
    enabled: Boolean(runId),
    staleTime: 0,
    gcTime: 30 * 60_000,
    retry: (failureCount: number, error: unknown) => !isNotFound(error) && failureCount < 2,
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET('/v1/studio/runs/{run_id}', {
        params: { path: { run_id: runId } },
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return upsertRunFromRest(queryClient, data);
    },
    refetchInterval: (): number | false => {
      const current = queryClient.getQueryData<Run>(runKeys.run(runId));
      return current && isActive(current.status) && opts.pollWhenActive() ? 3000 : false;
    },
  };
}

export function trackRunsInfiniteQueryOptions(queryClient: QueryClient, trackId: string) {
  return {
    queryKey: runKeys.runs(trackId),
    initialPageParam: null as string | null,
    gcTime: 30 * 60_000,
    retry: (failureCount: number, error: unknown) => !isNotFound(error) && failureCount < 2,
    queryFn: async ({ pageParam }: { pageParam: string | null }) => {
      try {
        const { data, error, response } = await apiClient.GET('/v1/studio/tracks/{track_id}/runs', {
          params: { path: { track_id: trackId }, query: { limit: 10, cursor: pageParam } },
        });
        if (error) throw new ApiRequestError(parseApiError(error, response.status));
        markRunsAvailable();
        // Each item goes through the run guard: a late page cannot roll a run back, and a run
        // that finished since the last read is noticed even when only the list holds it.
        return {
          ...data,
          items: data.items.map((run) => upsertRunFromRest(queryClient, run, 'runs-page')),
        };
      } catch (error) {
        if (isRunsFeatureOff(error)) markRunsUnavailable();
        throw error;
      }
    },
    getNextPageParam: (page: RunPage) => page.next_cursor ?? undefined,
  };
}

export function submitRunMutationOptions(queryClient: QueryClient, trackId: string) {
  return {
    scope: { id: studioScopes.track(trackId) },
    mutationFn: async ({ key, body }: { key: string; body: RunRequest }) => {
      try {
        const { data, error, response } = await apiClient.POST(
          '/v1/studio/tracks/{track_id}/runs',
          {
            params: {
              path: { track_id: trackId },
              header: { 'Idempotency-Key': key },
            },
            body,
          },
        );
        if (error) throw new ApiRequestError(parseApiError(error, response.status));
        markRunsAvailable();
        return data;
      } catch (error) {
        if (isRunsFeatureOff(error)) markRunsUnavailable();
        throw error;
      }
    },
    onSuccess: (run: Run) => {
      const effective = upsertRunFromRest(queryClient, run);
      prependOrMerge(queryClient, effective);
    },
  };
}

const cancelledHere = new Set<string>();

export function consumeCancelledHere(runId: string): boolean {
  const found = cancelledHere.has(runId);
  cancelledHere.delete(runId);
  return found;
}

export function cancelRunMutationOptions(queryClient: QueryClient, trackId: string) {
  return {
    scope: { id: studioScopes.track(trackId) },
    mutationFn: async ({ runId }: { runId: string }) => {
      cancelledHere.add(runId);
      try {
        const { data, error, response } = await apiClient.POST('/v1/studio/runs/{run_id}/cancel', {
          params: { path: { run_id: runId } },
        });
        if (error) throw new ApiRequestError(parseApiError(error, response.status));
        return data;
      } catch (error) {
        cancelledHere.delete(runId);
        if (error instanceof ApiRequestError && error.status_code === 404) {
          void queryClient.invalidateQueries({ queryKey: runKeys.runs(trackId) });
        }
        throw error;
      }
    },
    onSuccess: (run: Run) => {
      const effective = upsertRunFromRest(queryClient, run);
      prependOrMerge(queryClient, effective);
    },
  };
}

/** Reconcile active detail IDs from both detail and list caches after an SSE reconnect or tab resume. */
export async function refetchActiveRuns(queryClient: QueryClient): Promise<void> {
  const active = new Map<string, string>();
  for (const query of queryClient.getQueryCache().getAll()) {
    if (query.queryKey[0] !== studioKeys.all[0]) continue;
    if (query.queryKey[1] === 'run' && typeof query.queryKey[2] === 'string') {
      const run = query.state.data as Run | undefined;
      if (run && isActive(run.status)) active.set(run.id, run.track_id);
    }
    if (
      query.queryKey[1] === 'track' &&
      typeof query.queryKey[2] === 'string' &&
      query.queryKey[3] === 'runs'
    ) {
      const pages = query.state.data as RunListData | undefined;
      for (const run of pages?.pages.flatMap((page) => page.items) ?? []) {
        if (isActive(run.status)) active.set(run.id, run.track_id);
      }
    }
  }
  await Promise.all(
    [...active.keys()].map(async (runId) => {
      try {
        await queryClient.fetchQuery(
          runQueryOptions(queryClient, runId, { pollWhenActive: () => false }),
        );
      } catch {
        // A later event, resume, or panel poll can retry without interrupting the event stream.
      }
    }),
  );
}
