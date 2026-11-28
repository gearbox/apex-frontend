<script lang="ts">
  import { createMutation, useQueryClient } from '@tanstack/svelte-query';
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

  const queryClient = useQueryClient();
  const archive = createMutation(() => updateMemoryMutationOptions(queryClient));
  let memories = $state<Record<string, { title: string } | null>>({});
  let archivedIds = $state<string[]>([]);
  let memoryIds = $derived(memoryIdsFromDetail(run));
  let failureIssues = $derived(runFailureIssues(run));

  function memoryIdsFromDetail(value: StudioRun): string[] {
    const detail = value.error_detail;
    const ids = detail && Array.isArray(detail.memory_ids) ? detail.memory_ids : [];
    return ids.filter((id): id is string => typeof id === 'string');
  }

  $effect(() => {
    const ids = memoryIds;
    for (const id of ids) {
      if (id in memories) continue;
      void queryClient.fetchQuery(memoryQueryOptions(id)).then(
        (memory) => (memories[id] = { title: memory.title }),
        () => (memories[id] = null),
      );
    }
  });

  async function archiveMemory(id: string): Promise<void> {
    if (!artistId || archivedIds.includes(id)) return;
    try {
      await archive.mutateAsync({ id, artistId, patch: { status: 'archived' } });
      archivedIds = [...archivedIds, id];
    } catch {
      // The entry remains listed with a retryable action; no guessed state is shown.
    }
  }

  function unpin(id: string): void {
    forms.removeMemoryPin(run.kind, id);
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
          <li
            class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-bg p-3 text-sm"
          >
            <span
              >{id in memories
                ? (memories[id]?.title ?? m.studio_run_deleted_memory())
                : m.common_loading()}</span
            >
            <div class="flex gap-3">
              {#if archivedIds.includes(id)}
                <span class="text-text-muted">{m.studio_archived_tab()}</span>
              {:else}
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
