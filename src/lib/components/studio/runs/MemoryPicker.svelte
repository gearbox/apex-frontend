<script lang="ts">
  import { createInfiniteQuery } from '@tanstack/svelte-query';
  import { memoriesInfiniteQueryOptions } from '$lib/queries/studio';
  import type { CommonRunForm } from '$lib/studio/runs';
  import * as m from '$paraglide/messages';

  let {
    artistId,
    memoryIds = $bindable(),
    autoFill = $bindable(),
    disabled = false,
    issues = [],
    onchange,
  }: {
    artistId: string | null;
    memoryIds: CommonRunForm['memoryIds'];
    autoFill: boolean;
    disabled?: boolean;
    issues?: Array<{ index: number; message: string }>;
    onchange?: () => void;
  } = $props();

  const memories = createInfiniteQuery(() => ({
    ...memoriesInfiniteQueryOptions(artistId ?? '', 'active'),
    enabled: Boolean(artistId),
  }));
  let items = $derived(memories.data?.pages.flatMap((page) => page.items) ?? []);

  function toggle(id: string, checked: boolean): void {
    if (disabled) return;
    if (checked) {
      if (memoryIds.length >= 50 || memoryIds.includes(id)) return;
      memoryIds = [...memoryIds, id];
    } else memoryIds = memoryIds.filter((entry) => entry !== id);
    onchange?.();
  }
</script>

<section class="space-y-3 rounded-xl border border-border p-3" aria-labelledby="run-memory-heading">
  <div class="flex items-center justify-between gap-3">
    <div>
      <h3 id="run-memory-heading" class="font-semibold">{m.studio_run_memories()}</h3>
      <p class="text-xs text-text-muted">{m.studio_run_memory_order_hint()}</p>
    </div>
    <label class="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={autoFill}
        {disabled}
        onchange={(event) => {
          if (disabled) return;
          autoFill = event.currentTarget.checked;
          onchange?.();
        }}
      />
      {m.studio_run_memory_auto_fill()}
    </label>
  </div>
  {#if !artistId}
    <p class="text-sm text-text-muted">{m.studio_run_no_artist_memories()}</p>
  {:else if memories.isPending}
    <p role="status" class="text-sm text-text-muted">{m.common_loading()}</p>
  {:else if memories.isLoadingError}
    <p role="alert" class="text-sm text-danger">
      {m.studio_run_memories_error()}
      <button type="button" class="underline" onclick={() => void memories.refetch()}
        >{m.studio_retry()}</button
      >
    </p>
  {:else if items.length === 0}
    <p class="text-sm text-text-muted">{m.studio_run_no_active_memories()}</p>
  {:else}
    <ul class="max-h-52 space-y-2 overflow-y-auto">
      {#each items as memory (memory.id)}
        {@const pinIndex = memoryIds.indexOf(memory.id)}
        <li
          class="flex items-start gap-2 rounded-lg bg-surface p-2 {pinIndex >= 0 &&
          issues.some((issue) => issue.index === pinIndex)
            ? 'border border-danger'
            : ''}"
        >
          <input
            id={`run-memory-${memory.id}`}
            type="checkbox"
            checked={pinIndex >= 0}
            disabled={disabled || (pinIndex < 0 && memoryIds.length >= 50)}
            onchange={(event) => toggle(memory.id, event.currentTarget.checked)}
          />
          <label for={`run-memory-${memory.id}`} class="min-w-0 flex-1 cursor-pointer">
            <span class="font-medium">{memory.title}</span>
            <span class="ml-2 text-xs text-text-muted"
              >{m.studio_run_memory_salience({ level: String(memory.salience) })}</span
            >
            {#if pinIndex >= 0}
              <span class="ml-2 rounded-full bg-accent/15 px-2 py-0.5 text-xs text-accent">
                {m.studio_run_memory_pin_number({ number: String(pinIndex + 1) })}
              </span>
            {/if}
            <!-- An unpinned row's index is -1, which is also the index of a picker-wide issue. -->
            {#each issues.filter((issue) => pinIndex >= 0 && issue.index === pinIndex) as issue, index (index)}
              <span class="mt-1 block text-xs text-danger">{issue.message}</span>
            {/each}
          </label>
        </li>
      {/each}
    </ul>
    {#if memories.hasNextPage}
      <button
        type="button"
        class="text-sm text-accent underline"
        disabled={disabled || memories.isFetchingNextPage}
        onclick={() => void memories.fetchNextPage()}
        >{memories.isFetchingNextPage ? m.common_loading() : m.common_load_more()}</button
      >
    {/if}
  {/if}
  {#if artistId && memoryIds.some((id) => !items.some((memory) => memory.id === id))}
    <ul class="space-y-2">
      {#each memoryIds.filter((id) => !items.some((memory) => memory.id === id)) as id (id)}
        {@const pinIndex = memoryIds.indexOf(id)}
        <li
          class="flex items-center justify-between gap-3 rounded-lg border border-danger/50 bg-danger/5 p-2 text-sm"
        >
          <span>
            {m.studio_run_memory_unavailable()} · {id} · {m.studio_run_memory_pin_number({
              number: String(pinIndex + 1),
            })}
            {#each issues.filter((issue) => issue.index === pinIndex) as issue, index (index)}
              <span class="mt-1 block text-xs text-danger">{issue.message}</span>
            {/each}
          </span>
          <button
            type="button"
            class="shrink-0 text-accent underline"
            {disabled}
            onclick={() => toggle(id, false)}>{m.studio_run_unpin()}</button
          >
        </li>
      {/each}
    </ul>
  {/if}
  {#if issues.some((issue) => issue.index < 0)}
    <ul role="alert" class="space-y-1 text-xs text-danger">
      {#each issues.filter((issue) => issue.index < 0) as issue, index (index)}<li>
          {issue.message}
        </li>{/each}
    </ul>
  {/if}
  <p class="text-xs text-text-muted">{m.studio_run_memory_privacy()}</p>
</section>
