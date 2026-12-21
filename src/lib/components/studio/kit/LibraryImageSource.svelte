<script lang="ts">
  import { createInfiniteQuery } from '@tanstack/svelte-query';
  import type { Snippet } from 'svelte';
  import type { components } from '$lib/api/types';
  import { libraryListInfiniteQueryOptions } from '$lib/queries/library';
  import InfiniteScrollSentinel from '$lib/components/shared/InfiniteScrollSentinel.svelte';
  import LibraryImageGrid from './LibraryImageGrid.svelte';
  import * as m from '$paraglide/messages';

  type LibraryAssetItem = components['schemas']['LibraryAssetItem'];
  type LibrarySourceTab = 'uploads' | 'generated';
  let {
    enabled,
    busy,
    emptyMessage = m.studio_artwork_empty(),
    action,
  }: {
    enabled: boolean;
    busy: boolean;
    emptyMessage?: string;
    action: Snippet<[LibraryAssetItem]>;
  } = $props();

  let source = $state<LibrarySourceTab>('uploads');
  const libraryQuery = createInfiniteQuery(() => ({
    ...libraryListInfiniteQueryOptions({
      source: source === 'uploads' ? 'upload' : 'output',
      media_type: 'image',
    }),
    enabled,
  }));
  let items = $derived(libraryQuery.data?.pages.flatMap((page) => page.items) ?? []);
</script>

<div class="flex gap-2">
  <button
    class="min-h-11 px-3 text-sm font-semibold {source === 'uploads'
      ? 'text-accent'
      : 'text-text-muted'}"
    type="button"
    aria-pressed={source === 'uploads'}
    disabled={busy}
    onclick={() => (source = 'uploads')}>{m.studio_artwork_uploads()}</button
  >
  <button
    class="min-h-11 px-3 text-sm font-semibold {source === 'generated'
      ? 'text-accent'
      : 'text-text-muted'}"
    type="button"
    aria-pressed={source === 'generated'}
    disabled={busy}
    onclick={() => (source = 'generated')}>{m.studio_artwork_generated()}</button
  >
</div>

{#if libraryQuery.isLoading}
  <p role="status" class="py-8 text-center text-sm text-text-muted">{m.common_loading()}</p>
{:else if libraryQuery.isLoadingError}
  <p role="alert" class="text-sm text-danger">{m.library_load_error()}</p>
  <button
    class="min-h-11 rounded-lg border border-border px-4"
    type="button"
    onclick={() => void libraryQuery.refetch().catch(() => undefined)}>{m.studio_retry()}</button
  >
{:else if items.length === 0}
  <p class="py-8 text-center text-sm text-text-muted">{emptyMessage}</p>
{:else}
  <LibraryImageGrid {items} {action}>
    {#snippet footer()}
      {#if libraryQuery.isFetchNextPageError}
        <p class="col-span-full text-sm text-danger" role="alert">{m.library_load_error()}</p>
        <button
          class="col-span-full min-h-11 rounded-lg border border-border px-4"
          type="button"
          onclick={() => void libraryQuery.fetchNextPage().catch(() => undefined)}
          >{m.studio_retry()}</button
        >
      {/if}
      <div class="col-span-full">
        <InfiniteScrollSentinel
          onVisible={() => void libraryQuery.fetchNextPage()}
          disabled={!libraryQuery.hasNextPage ||
            libraryQuery.isFetchingNextPage ||
            libraryQuery.isFetchNextPageError}
        />
      </div>
    {/snippet}
  </LibraryImageGrid>
{/if}
