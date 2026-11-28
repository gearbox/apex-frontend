<script lang="ts">
  import {
    createMutation,
    createQuery,
    useIsMutating,
    useQueryClient,
  } from '@tanstack/svelte-query';
  import Sheet from '$lib/components/shared/Sheet.svelte';
  import TrackDocumentView from '$lib/components/studio/TrackDocumentView.svelte';
  import RunFailure from './RunFailure.svelte';
  import { eventStreamStatus } from '$lib/stores/eventStream';
  import { addToast } from '$lib/stores/toasts';
  import { studioScopes } from '$lib/queries/studio';
  import { runQueryOptions } from '$lib/queries/studioRuns';
  import { setCurrentMutationOptions, versionQueryOptions } from '$lib/queries/studioVersions';
  import { studioTrackHistory } from '$lib/studio/paths';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { runGlobalWarnings, runWarningLineNotes } from '$lib/studio/runs';
  import type { RunForms } from '$lib/studio/runForms.svelte';
  import * as m from '$paraglide/messages';

  type ConfirmAction =
    | { kind: 'detach-lyrics'; planId: string }
    | { kind: 'switch-plan'; planId: string; lyricsId: string; planNumber: number };

  let {
    runId,
    projectId,
    trackId,
    artistId,
    forms,
    currentPlanVersionId,
    currentLyricsVersionId,
    onclose,
    onunavailable,
    onwriteLyrics,
  }: {
    runId: string;
    projectId: string;
    trackId: string;
    artistId: string | null;
    forms: RunForms;
    currentPlanVersionId: string | null;
    currentLyricsVersionId: string | null;
    onclose: () => void;
    onunavailable: () => void;
    onwriteLyrics: (planId: string) => void;
  } = $props();

  const queryClient = useQueryClient();
  const session = componentSession();
  const run = createQuery(() => ({
    ...runQueryOptions(queryClient, runId, {
      pollWhenActive: () => $eventStreamStatus !== 'connected',
    }),
    enabled: Boolean(runId),
  }));
  let resultVersionId = $derived(
    run.data?.status === 'succeeded'
      ? run.data.kind === 'plan'
        ? run.data.result_plan_version_id
        : run.data.result_lyrics_version_id
      : null,
  );
  const resultVersion = createQuery(() => ({
    ...versionQueryOptions(resultVersionId ?? ''),
    enabled: Boolean(resultVersionId),
  }));
  const resultLyrics = $derived(resultVersion.data?.kind === 'lyrics' ? resultVersion.data : null);
  const resultPlan = $derived(resultVersion.data?.kind === 'plan' ? resultVersion.data : null);
  const basedOnPlan = createQuery(() => ({
    ...versionQueryOptions(resultLyrics?.based_on_plan_version_id ?? ''),
    enabled: Boolean(resultLyrics),
  }));
  const setCurrent = createMutation(() =>
    setCurrentMutationOptions(queryClient, projectId, trackId),
  );
  // Any queued or running write on this track, whichever surface started it.
  const trackWrites = useIsMutating({
    predicate: (mutation) => mutation.options.scope?.id === studioScopes.track(trackId),
  });
  let confirmation = $state<ConfirmAction | null>(null);
  let adopting = $state(false);
  let adoptBlocked = $derived(adopting || trackWrites.current > 0);
  let adoptedPlanId = $state('');
  let actionError = $state('');
  let warnings = $derived(run.data ? runGlobalWarnings(run.data) : []);
  let lineNotes = $derived(
    run.data && resultLyrics ? runWarningLineNotes(run.data, resultLyrics.content) : undefined,
  );
  let revisionUnchanged = $derived(
    run.data?.warnings.some((warning) => warning.code === 'revision_unchanged') ?? false,
  );

  async function adoptPlan(planId: string, detach: boolean): Promise<void> {
    const captured = session.capture();
    adopting = true;
    actionError = '';
    try {
      await setCurrent.mutateAsync(
        detach ? { plan_version_id: planId, lyrics_version_id: null } : { plan_version_id: planId },
      );
      adoptedPlanId = planId;
      confirmation = null;
      if (!captured.active) {
        addToast({ type: 'success', message: m.studio_run_adopted_late() });
      }
    } catch {
      if (captured.active) actionError = m.studio_run_adopt_error();
      else addToast({ type: 'error', message: m.studio_run_adopt_error() });
    } finally {
      adopting = false;
    }
  }

  async function adoptLyrics(planId: string, lyricsId: string, switchPlan: boolean): Promise<void> {
    const captured = session.capture();
    adopting = true;
    actionError = '';
    try {
      await setCurrent.mutateAsync(
        switchPlan
          ? { plan_version_id: planId, lyrics_version_id: lyricsId }
          : { lyrics_version_id: lyricsId },
      );
      confirmation = null;
      if (!captured.active) addToast({ type: 'success', message: m.studio_run_adopted_late() });
    } catch {
      if (captured.active) actionError = m.studio_run_adopt_error();
      else addToast({ type: 'error', message: m.studio_run_adopt_error() });
    } finally {
      adopting = false;
    }
  }

  function startPlanAdoption(): void {
    if (!resultPlan || revisionUnchanged) return;
    if (currentLyricsVersionId) confirmation = { kind: 'detach-lyrics', planId: resultPlan.id };
    else void adoptPlan(resultPlan.id, false);
  }

  function startLyricsAdoption(): void {
    if (!resultLyrics || !basedOnPlan.data || revisionUnchanged) return;
    const plan = basedOnPlan.data;
    if (plan.id !== currentPlanVersionId) {
      confirmation = {
        kind: 'switch-plan',
        planId: plan.id,
        lyricsId: resultLyrics.id,
        planNumber: plan.version_number,
      };
    } else void adoptLyrics(plan.id, resultLyrics.id, false);
  }
</script>

{#if runId}
  <Sheet ariaLabel={m.studio_run_result_title()} {onclose} panelClass="max-w-3xl">
    {#if run.isPending}
      <p role="status">{m.common_loading()}</p>
    {:else if run.isLoadingError || !run.data}
      <h2 class="font-display text-xl font-semibold">{m.studio_run_unavailable_title()}</h2>
      <p class="mt-2 text-sm text-text-muted">{m.studio_run_unavailable()}</p>
      <button
        type="button"
        class="mt-4 rounded-lg border border-border px-3 py-2"
        onclick={onunavailable}>{m.common_close()}</button
      >
    {:else}
      <div class="flex items-start justify-between gap-4">
        <div>
          <h2 class="font-display text-xl font-semibold">{m.studio_run_result_title()}</h2>
          <p class="mt-1 text-sm text-text-muted">
            {m.studio_run_version_label({
              version: String(resultVersion.data?.version_number ?? ''),
            })}
          </p>
        </div>
        <div class="flex shrink-0 items-center gap-3">
          <a class="text-sm text-accent underline" href={studioTrackHistory(projectId, trackId)}
            >{m.studio_run_open_history()}</a
          >
          <button
            type="button"
            class="rounded-lg border border-border px-3 py-2 text-sm"
            onclick={onclose}>{m.common_close()}</button
          >
        </div>
      </div>
      {#if run.data.status === 'queued' || run.data.status === 'running'}
        <p class="mt-4 rounded-lg bg-surface p-3 text-sm">{m.studio_run_waiting_result()}</p>
      {:else if run.data.status === 'failed'}
        <RunFailure run={run.data} {artistId} {forms} />
      {:else if run.data.status === 'cancelled'}
        <p class="mt-4 text-sm">{m.studio_run_status_cancelled()} · {m.studio_run_refunded()}</p>
      {:else if resultPlan}
        <div class="mt-5">
          <TrackDocumentView plan={resultPlan.content} lyrics={null} emptyLyrics="" />
        </div>
        <div class="mt-5 flex flex-wrap gap-2">
          {#if currentPlanVersionId === resultPlan.id || adoptedPlanId === resultPlan.id}
            <button type="button" class="rounded-lg border border-border px-4 py-2" disabled
              >{m.studio_history_current()}</button
            >
          {:else}
            <button
              type="button"
              class="rounded-lg bg-accent px-4 py-2 font-semibold text-bg disabled:opacity-50"
              disabled={adoptBlocked}
              onclick={startPlanAdoption}>{m.studio_run_use_plan()}</button
            >
          {/if}
          {#if adoptedPlanId === resultPlan.id}
            <button
              type="button"
              class="rounded-lg border border-border px-4 py-2"
              onclick={() => onwriteLyrics(resultPlan.id)}
              >{m.studio_run_write_lyrics_with_ai()}</button
            >
          {/if}
        </div>
      {:else if resultLyrics}
        {#if warnings.length}
          <ul
            class="mt-4 space-y-1 rounded-lg bg-warning/10 p-3 text-sm text-warning"
            aria-label={m.studio_run_warnings()}
          >
            {#each warnings as warning, index (index)}<li>{warning}</li>{/each}
          </ul>
        {/if}
        {#if basedOnPlan.isPending}
          <p role="status" class="mt-4">{m.common_loading()}</p>
        {:else if basedOnPlan.data?.kind === 'plan'}
          <div class="mt-5">
            <TrackDocumentView
              plan={basedOnPlan.data.content}
              lyrics={resultLyrics.content}
              {lineNotes}
            />
          </div>
          <div class="mt-5 flex flex-wrap gap-2">
            {#if revisionUnchanged || currentLyricsVersionId === resultLyrics.id}
              <button type="button" class="rounded-lg border border-border px-4 py-2" disabled
                >{m.studio_history_current()}</button
              >
            {:else}
              <button
                type="button"
                class="rounded-lg bg-accent px-4 py-2 font-semibold text-bg disabled:opacity-50"
                disabled={adoptBlocked}
                onclick={startLyricsAdoption}>{m.studio_run_use_lyrics()}</button
              >
            {/if}
          </div>
        {/if}
      {/if}
      {#if run.data.status === 'succeeded' && run.data.warnings.some((warning) => warning.code === 'parent_version_replaced')}
        <p class="mt-4 text-sm text-text-muted">{m.studio_run_warning_parent_replaced()}</p>
      {/if}
      {#if run.data.status === 'succeeded' && run.data.warnings.some((warning) => warning.code === 'revision_incomplete')}
        <p class="mt-2 text-sm text-text-muted">{m.studio_run_warning_revision_incomplete()}</p>
      {/if}
      {#if run.data.status === 'succeeded' && run.data.warnings.some((warning) => warning.code === 'pinned_memory_unavailable')}
        {@const warning = run.data.warnings.find(
          (item) => item.code === 'pinned_memory_unavailable',
        )}
        <p class="mt-2 text-sm text-text-muted">
          {m.studio_run_warning_pinned_memory({ count: String(warning?.count ?? 0) })}
        </p>
      {/if}
      {#if resultVersion.isLoadingError || (run.data.status === 'succeeded' && resultVersionId && !resultVersion.data)}
        <p role="alert" class="mt-4 text-sm text-danger">{m.studio_run_result_load_error()}</p>
      {/if}
      {#if actionError}<p role="alert" class="mt-3 text-sm text-danger">{actionError}</p>{/if}
    {/if}
  </Sheet>
{/if}

{#if confirmation}
  <div
    class="fixed inset-0 z-[220] flex items-center justify-center bg-black/60 p-4"
    role="presentation"
  >
    <div
      class="w-full max-w-md space-y-4 rounded-2xl border border-border bg-bg p-5 shadow-2xl"
      role="dialog"
      tabindex="-1"
      aria-modal="true"
      aria-labelledby="run-adoption-confirm-title"
    >
      <h2 id="run-adoption-confirm-title" class="font-display text-lg font-semibold">
        {m.studio_run_confirm_adoption()}
      </h2>
      <p class="text-sm text-text-muted">
        {confirmation.kind === 'detach-lyrics'
          ? m.studio_run_detach_lyrics_confirm()
          : m.studio_run_switch_plan_confirm({ version: String(confirmation.planNumber) })}
      </p>
      <div class="flex justify-end gap-2">
        <button
          type="button"
          class="rounded-lg border border-border px-3 py-2"
          disabled={adopting}
          onclick={() => (confirmation = null)}>{m.common_cancel()}</button
        >
        <button
          type="button"
          class="rounded-lg bg-accent px-3 py-2 font-semibold text-bg disabled:opacity-50"
          disabled={adoptBlocked}
          onclick={() => {
            if (confirmation?.kind === 'detach-lyrics') void adoptPlan(confirmation.planId, true);
            else if (confirmation)
              void adoptLyrics(confirmation.planId, confirmation.lyricsId, true);
          }}>{adopting ? m.studio_run_adopting() : m.studio_run_confirm_use()}</button
        >
      </div>
    </div>
  </div>
{/if}
