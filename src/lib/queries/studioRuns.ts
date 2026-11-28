import type { InfiniteData, QueryClient } from '@tanstack/svelte-query';
import apiClient from '$lib/api/client';
import { ApiRequestError, parseApiError } from '$lib/api/errors';
import type { components } from '$lib/api/types';
import type { StudioRunUpdatedPayload } from '$lib/api/events';
import { studioKeys, studioScopes } from './studio';
import { markRunsAvailable, markRunsUnavailable } from './studioRunsAvailability';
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

function mergeIntoPages(data: RunListData | undefined, incoming: Run): RunListData | undefined {
  if (!data) return data;
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.map((item) => {
        if (item.id !== incoming.id) return item;
        return incoming.revision > item.revision ? { ...item, ...incoming } : item;
      }),
    })),
  };
}

function listHasRun(data: RunListData | undefined, runId: string): boolean {
  return data?.pages.some((page) => page.items.some((item) => item.id === runId)) ?? false;
}

/** Apply a REST snapshot through the same monotonic detail guard used by events. */
function upsertRunFromRest(queryClient: QueryClient, incoming: Run): Run {
  const key = runKeys.run(incoming.id);
  const cached = queryClient.getQueryData<Run>(key);
  const listKey = runKeys.runs(incoming.track_id);
  const data = queryClient.getQueryData<RunListData>(listKey);
  const listRun = data?.pages.flatMap((page) => page.items).find((run) => run.id === incoming.id);
  const latestRevision = Math.max(cached?.revision ?? 0, listRun?.revision ?? 0);
  const incomingIsLatest = incoming.revision > latestRevision;
  const effective = incomingIsLatest
    ? incoming
    : listRun && listRun.revision > (cached?.revision ?? 0)
      ? listRun
      : (cached ?? incoming);
  const advanced = !cached || incoming.revision > cached.revision;
  if (!cached || effective.revision > cached.revision) {
    queryClient.setQueryData(key, effective);
  }

  if (data && listHasRun(data, incoming.id)) {
    queryClient.setQueryData<RunListData>(listKey, (old) => mergeIntoPages(old, effective));
  } else {
    void queryClient.invalidateQueries({ queryKey: listKey });
  }
  if (advanced && isTerminal(effective.status)) {
    if (effective.status === 'succeeded') {
      const kind = effective.result_plan_version_id ? 'plan' : 'lyrics';
      void queryClient.invalidateQueries({
        queryKey: studioKeys.versions(incoming.track_id, kind),
      });
    }
  }
  return effective;
}

/** Apply only the small revisioned event frame; result fields always come from REST. */
export function upsertRunFromEvent(
  queryClient: QueryClient,
  payload: StudioRunUpdatedPayload,
): 'applied' | 'stale' | 'unknown' {
  const key = runKeys.run(payload.run_id);
  const cached = queryClient.getQueryData<Run>(key);
  const listKey = runKeys.runs(payload.track_id);
  const data = queryClient.getQueryData<RunListData>(listKey);
  const inList = listHasRun(data, payload.run_id);
  const listRun = data?.pages
    .flatMap((page) => page.items)
    .find((run) => run.id === payload.run_id);
  if (payload.revision <= Math.max(cached?.revision ?? 0, listRun?.revision ?? 0)) return 'stale';
  const patch = {
    status: payload.status,
    stage: payload.stage,
    revision: payload.revision,
    error_code: payload.error_code,
  };
  if (cached) queryClient.setQueryData(key, { ...cached, ...patch });
  if (data && inList) {
    queryClient.setQueryData<RunListData>(listKey, (old) => {
      if (!old) return old;
      return {
        ...old,
        pages: old.pages.map((page) => ({
          ...page,
          items: page.items.map((item) =>
            item.id === payload.run_id && payload.revision > item.revision
              ? { ...item, ...patch }
              : item,
          ),
        })),
      };
    });
  }
  if (!cached && !inList) {
    void queryClient.invalidateQueries({ queryKey: listKey });
    return 'unknown';
  }
  if (isTerminal(payload.status)) {
    void queryClient.invalidateQueries({ queryKey: key, exact: true });
    if (payload.status === 'succeeded') {
      void queryClient.invalidateQueries({
        queryKey: studioKeys.versions(
          payload.track_id,
          payload.kind === 'plan' ? 'plan' : 'lyrics',
        ),
      });
    }
  }
  return 'applied';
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
        return run.revision > item.revision ? { ...item, ...run } : item;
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
  opts: { pollWhenActive: () => boolean; onTerminal?: (run: Run) => void },
) {
  return {
    queryKey: runKeys.run(runId),
    enabled: Boolean(runId),
    staleTime: 0,
    retry: (failureCount: number, error: unknown) => !isNotFound(error) && failureCount < 2,
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET('/v1/studio/runs/{run_id}', {
        params: { path: { run_id: runId } },
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      const effective = upsertRunFromRest(queryClient, data);
      if (isTerminal(effective.status)) opts.onTerminal?.(effective);
      return effective;
    },
    refetchInterval: (): number | false => {
      const current = queryClient.getQueryData<Run>(runKeys.run(runId));
      return current && isActive(current.status) && opts.pollWhenActive() ? 3000 : false;
    },
  };
}

export function trackRunsInfiniteQueryOptions(trackId: string) {
  return {
    queryKey: runKeys.runs(trackId),
    initialPageParam: null as string | null,
    retry: (failureCount: number, error: unknown) => !isNotFound(error) && failureCount < 2,
    queryFn: async ({ pageParam }: { pageParam: string | null }) => {
      try {
        const { data, error, response } = await apiClient.GET('/v1/studio/tracks/{track_id}/runs', {
          params: { path: { track_id: trackId }, query: { limit: 10, cursor: pageParam } },
        });
        if (error) throw new ApiRequestError(parseApiError(error, response.status));
        markRunsAvailable();
        return data;
      } catch (error) {
        if (isNotFound(error)) markRunsUnavailable();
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
        if (isNotFound(error)) markRunsUnavailable();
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
        if (isNotFound(error)) markRunsUnavailable();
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
