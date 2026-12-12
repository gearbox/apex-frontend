<script lang="ts">
  import {
    createInfiniteQuery,
    createMutation,
    createQuery,
    useQueryClient,
  } from '@tanstack/svelte-query';
  import { ApiRequestError } from '$lib/api/errors';
  import { eventStreamStatus } from '$lib/stores/eventStream';
  import { addToast } from '$lib/stores/toasts';
  import { isActiveRun, type RunKind, type StudioRun } from '$lib/studio/runs';
  import {
    cancelRunMutationOptions,
    runKeys,
    runQueryOptions,
    trackRunsInfiniteQueryOptions,
  } from '$lib/queries/studioRuns';
  import { isRunsFeatureOff } from '$lib/queries/studioRunsAvailability';
  import RunCard from './RunCard.svelte';
  import * as m from '$paraglide/messages';

  let {
    trackId,
    startBlocked,
    onview,
    onretry,
  }: {
    trackId: string;
    startBlocked: boolean;
    onview: (run: StudioRun) => void;
    onretry: (kind: RunKind, run: StudioRun) => void;
  } = $props();

  const queryClient = useQueryClient();
  const runsQuery = createInfiniteQuery(() => trackRunsInfiniteQueryOptions(queryClient, trackId));
  const cancel = createMutation(() => cancelRunMutationOptions(queryClient, trackId));
  let runs = $derived(
    runsQuery.data?.pages
      .flatMap((page) => page.items)
      .filter((run) => run.kind !== 'storyboard') ?? [],
  );
  let activeRun = $derived(runs.find((run) => isActiveRun(run)) ?? null);
  let recentRuns = $derived(runs.filter((run) => run.id !== activeRun?.id));
  let activeRunQuery = createQuery(() => ({
    ...runQueryOptions(queryClient, activeRun?.id ?? '', {
      pollWhenActive: () => $eventStreamStatus !== 'connected',
    }),
    enabled: Boolean(activeRun?.id),
  }));
  let loadingNotFound = $derived(isRunsFeatureOff(runsQuery.error));

  async function cancelRun(run: StudioRun): Promise<void> {
    try {
      await cancel.mutateAsync({ runId: run.id });
    } catch (error) {
      if (
        error instanceof ApiRequestError &&
        error.status_code === 409 &&
        error.error === 'run_not_cancellable'
      ) {
        void queryClient.refetchQueries({ queryKey: runKeys.run(run.id), exact: true });
        void queryClient.invalidateQueries({ queryKey: runKeys.runs(trackId) });
        addToast({ type: 'info', message: m.studio_run_already_started() });
      } else if (error instanceof ApiRequestError && error.error === 'not_found') {
        addToast({ type: 'info', message: m.studio_run_no_longer_available() });
      } else {
        addToast({ type: 'error', message: m.studio_run_cancel_error() });
      }
    }
  }

  function retry(run: StudioRun): void {
    if (run.kind !== 'storyboard' && run.kind !== 'shot_prompt') onretry(run.kind, run);
  }
</script>

{#if !loadingNotFound}
  <section class="mt-8 space-y-4" aria-labelledby="studio-runs-heading">
    <div class="flex items-center justify-between gap-3">
      <h2 id="studio-runs-heading" class="font-display text-xl font-semibold">
        {m.studio_runs_title()}
      </h2>
      {#if runsQuery.isFetching && !runsQuery.isPending}
        <span class="text-xs text-text-muted" role="status">{m.studio_runs_refreshing()}</span>
      {/if}
    </div>
    {#if runsQuery.isPending}
      <p role="status" class="text-sm text-text-muted">{m.common_loading()}</p>
    {:else if runsQuery.isLoadingError}
      <div role="alert" class="rounded-xl border border-danger/30 p-4">
        <p class="text-sm">{m.studio_runs_load_error()}</p>
        <button
          type="button"
          class="mt-2 text-sm text-accent underline"
          onclick={() => void runsQuery.refetch()}>{m.studio_retry()}</button
        >
      </div>
    {:else}
      {#if runsQuery.isRefetchError}
        <p role="status" class="rounded-lg bg-warning/10 p-3 text-sm text-warning">
          {m.studio_runs_refresh_error()}
          <button type="button" class="ml-2 underline" onclick={() => void runsQuery.refetch()}
            >{m.studio_retry()}</button
          >
        </p>
      {/if}
      {#if activeRun}
        <div class="space-y-2">
          <h3 class="text-xs font-semibold uppercase tracking-wide text-text-muted">
            {m.studio_runs_active()}
          </h3>
          <RunCard
            run={activeRunQuery.data ?? activeRun}
            oncancel={cancelRun}
            {onview}
            onretry={retry}
            {startBlocked}
          />
        </div>
      {/if}
      {#if recentRuns.length}
        <div class="space-y-2">
          <h3 class="text-xs font-semibold uppercase tracking-wide text-text-muted">
            {m.studio_runs_recent()}
          </h3>
          {#each recentRuns as run (run.id)}
            <RunCard {run} oncancel={cancelRun} {onview} onretry={retry} {startBlocked} />
          {/each}
        </div>
      {:else if !activeRun}
        <p class="rounded-xl border border-dashed border-border p-4 text-sm text-text-muted">
          {m.studio_runs_empty()}
        </p>
      {/if}
      {#if runsQuery.hasNextPage}
        <button
          type="button"
          class="rounded-lg border border-border px-3 py-2 text-sm"
          disabled={runsQuery.isFetchingNextPage}
          onclick={() => void runsQuery.fetchNextPage()}
          >{runsQuery.isFetchingNextPage ? m.common_loading() : m.studio_runs_load_more()}</button
        >
      {/if}
    {/if}
  </section>
{/if}
