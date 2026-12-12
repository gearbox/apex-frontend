<script lang="ts">
  import { untrack } from 'svelte';
  import { createMutation, useQueryClient } from '@tanstack/svelte-query';
  import { ApiRequestError } from '$lib/api/errors';
  import { memoryQueryOptions, updateMemoryMutationOptions } from '$lib/queries/studio';
  import type { RunForms } from '$lib/studio/runForms.svelte';
  import { runFailureIssues, runFailureMessage, type StudioRun } from '$lib/studio/runs';
  import * as m from '$paraglide/messages';

  let {
    run,
    artistId,
    forms,
  }: {
    run: StudioRun;
    artistId: string | null;
    forms: RunForms;
  } = $props();

  type MemoryEntry = { state: 'loading' | 'deleted' | 'error' } | { state: 'ready'; title: string };

  const queryClient = useQueryClient();
  const archive = createMutation(() => updateMemoryMutationOptions(queryClient));
  let memories = $state<Record<string, MemoryEntry>>({});
  let archivedIds = $state<string[]>([]);
  let archiveFailedIds = $state<string[]>([]);
  let memoryIds = $derived(memoryIdsFromDetail(run));
  let failureIssues = $derived(runFailureIssues(run));

  function memoryIdsFromDetail(value: StudioRun): string[] {
    const detail = value.error_detail;
    const ids = detail && Array.isArray(detail.memory_ids) ? detail.memory_ids : [];
    return ids.filter((id): id is string => typeof id === 'string');
  }

  async function loadMemory(id: string): Promise<void> {
    memories[id] = { state: 'loading' };
    try {
      const memory = await queryClient.fetchQuery(memoryQueryOptions(id));
      memories[id] = { state: 'ready', title: memory.title };
    } catch (cause) {
      // Only a 404 means the entry is gone. Anything else says nothing about it.
      const gone = cause instanceof ApiRequestError && cause.status_code === 404;
      memories[id] = { state: gone ? 'deleted' : 'error' };
    }
  }

  $effect(() => {
    const ids = memoryIds;
    untrack(() => {
      for (const id of ids) if (!(id in memories)) void loadMemory(id);
    });
  });

  function memoryLabel(entry: MemoryEntry | undefined): string {
    if (entry?.state === 'ready') return entry.title;
    if (entry?.state === 'deleted') return m.studio_run_deleted_memory();
    if (entry?.state === 'error') return m.studio_run_memory_load_error();
    return m.common_loading();
  }

  async function archiveMemory(id: string): Promise<void> {
    if (!artistId || archivedIds.includes(id)) return;
    archiveFailedIds = archiveFailedIds.filter((failed) => failed !== id);
    try {
      await archive.mutateAsync({ id, artistId, patch: { status: 'archived' } });
      archivedIds = [...archivedIds, id];
    } catch {
      archiveFailedIds = [...archiveFailedIds, id];
    }
  }

  function unpin(id: string): void {
    if (run.kind !== 'storyboard' && run.kind !== 'shot_prompt') {
      forms.removeMemoryPin(run.id, run.kind, id);
    }
  }
</script>

<section
  class="mt-4 space-y-3 rounded-xl border border-danger/30 bg-danger/5 p-4"
  aria-labelledby="run-failure-heading"
>
  <h3 id="run-failure-heading" class="font-semibold text-danger">
    {runFailureMessage(run.error_code)}
  </h3>
  <p class="text-sm">{m.studio_run_refunded()}</p>
  {#if run.error_code === 'content_policy_refused'}
    {#if memoryIds.length}
      <p class="text-sm text-text-muted">{m.studio_run_memory_attribution_caveat()}</p>
      <ul class="space-y-2">
        {#each memoryIds as id (id)}
          {@const entry = memories[id]}
          <li
            class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-bg p-3 text-sm"
          >
            <span>{memoryLabel(entry)}</span>
            <div class="flex gap-3">
              {#if entry?.state === 'error'}
                <button
                  type="button"
                  class="text-accent underline"
                  onclick={() => void loadMemory(id)}>{m.common_retry()}</button
                >
              {/if}
              {#if archivedIds.includes(id)}
                <span class="text-text-muted">{m.studio_archived_tab()}</span>
              {:else if entry?.state !== 'deleted'}
                <button
                  type="button"
                  class="text-accent underline disabled:opacity-50"
                  disabled={!artistId || archive.isPending}
                  onclick={() => void archiveMemory(id)}>{m.studio_archive()}</button
                >
              {/if}
              <button type="button" class="text-accent underline" onclick={() => unpin(id)}
                >{m.studio_run_unpin()}</button
              >
            </div>
            {#if archiveFailedIds.includes(id)}
              <p role="alert" class="w-full text-xs text-danger">
                {m.studio_run_memory_archive_error()}
              </p>
            {/if}
          </li>
        {/each}
      </ul>
    {:else}
      <p class="text-sm text-text-muted">{m.studio_run_refusal_without_memory_ids()}</p>
    {/if}
  {/if}
  {#if failureIssues.length}
    <ul class="space-y-1 text-sm">
      {#each failureIssues as issue, index (index)}<li>{issue}</li>{/each}
    </ul>
  {/if}
</section>
