<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { ArrowUpRight, LoaderCircle } from '@lucide/svelte';
  import {
    isActiveRun,
    runFailureMessage,
    runKindLabel,
    runStageLabel,
    type StudioRun,
  } from '$lib/studio/runs';
  import * as m from '$paraglide/messages';

  let {
    run,
    oncancel,
    onview,
    onretry,
    startBlocked,
  }: {
    run: StudioRun;
    oncancel: (run: StudioRun) => void;
    onview: (run: StudioRun) => void;
    onretry: (run: StudioRun) => void;
    startBlocked: boolean;
  } = $props();

  let now = $state(Date.now());
  let timer: ReturnType<typeof setInterval> | undefined;
  let active = $derived(isActiveRun(run));
  let elapsed = $derived(
    Math.max(0, Math.floor((now - Date.parse(run.started_at ?? run.created_at)) / 1000)),
  );

  onMount(() => {
    if (active) timer = setInterval(() => (now = Date.now()), 1000);
  });
  onDestroy(() => {
    if (timer) clearInterval(timer);
  });

  function elapsedText(seconds: number): string {
    const minutes = Math.floor(seconds / 60);
    const remaining = seconds % 60;
    return minutes
      ? m.studio_run_elapsed_minutes({ minutes: String(minutes), seconds: String(remaining) })
      : m.studio_run_elapsed_seconds({ seconds: String(remaining) });
  }
</script>

<article class="rounded-xl border border-border bg-surface p-4" data-run-id={run.id}>
  <div class="flex flex-wrap items-start justify-between gap-3">
    <div class="min-w-0">
      <h3 class="font-semibold">{runKindLabel(run.kind)}</h3>
      <p class="mt-1 text-sm text-text-muted">
        {#if run.status === 'queued'}{m.studio_run_status_queued()}
        {:else if run.status === 'running'}{m.studio_run_status_running()}
        {:else if run.status === 'succeeded'}{m.studio_run_status_succeeded()}
        {:else if run.status === 'failed'}{m.studio_run_status_failed()}
        {:else}{m.studio_run_status_cancelled()}{/if}
        · {m.studio_run_price_tokens({ count: String(run.price_tokens) })}
      </p>
    </div>
    {#if active}<LoaderCircle
        size={18}
        class="animate-spin text-accent"
        aria-label={m.studio_run_status_running()}
      />{/if}
  </div>

  {#if active}
    <div class="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm">
      <p>
        {run.status === 'queued' ? m.studio_run_queued() : runStageLabel(run.stage)} · {elapsedText(
          elapsed,
        )}
      </p>
      {#if run.status === 'queued'}
        <button
          type="button"
          class="rounded-lg border border-border px-3 py-2"
          onclick={() => oncancel(run)}
        >
          {m.studio_run_cancel()}
        </button>
      {/if}
    </div>
  {:else if run.status === 'succeeded'}
    <button
      type="button"
      class="mt-3 inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm font-medium"
      onclick={() => onview(run)}
    >
      {m.studio_run_view_result()}
      <ArrowUpRight size={16} aria-hidden="true" />
    </button>
  {:else if run.status === 'failed'}
    <p class="mt-3 text-sm text-danger">
      {runFailureMessage(run.error_code)} · {m.studio_run_refunded()}
    </p>
    <div class="mt-3 flex flex-wrap items-center gap-3">
      <button
        type="button"
        class="rounded-lg border border-border px-3 py-2 text-sm font-medium"
        disabled={startBlocked}
        title={startBlocked ? m.studio_run_in_progress() : undefined}
        onclick={() => onretry(run)}
      >
        {m.studio_run_try_again()}
      </button>
      <button type="button" class="text-sm text-accent underline" onclick={() => onview(run)}
        >{m.studio_run_details()}</button
      >
    </div>
  {:else}
    <p class="mt-3 text-sm text-text-muted">
      {m.studio_run_status_cancelled()} · {m.studio_run_refunded()}
    </p>
  {/if}
</article>
