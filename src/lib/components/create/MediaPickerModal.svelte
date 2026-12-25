<script lang="ts">
  import { autoPagingBlocked } from '$lib/queries/pagination';
  import { onMount, onDestroy } from 'svelte';
  import { createInfiniteQuery, createMutation, useQueryClient } from '@tanstack/svelte-query';
  import { X, Check, Trash2 } from '@lucide/svelte';
  import {
    libraryListInfiniteQueryOptions,
    libraryAssetQueryOptions,
    deleteAssetMutationOptions,
  } from '$lib/queries/library';
  import { generationStore } from '$lib/stores/generation';
  import { sourceMediaLimitViolation } from '$lib/utils/sourceLimits';
  import { addToast } from '$lib/stores/toasts';
  import { isDesktop } from '$lib/utils/breakpoints';
  import { assetLabel } from '$lib/utils/assetName';
  import type { components } from '$lib/api/types';
  import Media from '$lib/media/Media.svelte';
  import { mediaFallbackSrc } from '$lib/media/index';
  import InfiniteScrollSentinel from '$lib/components/shared/InfiniteScrollSentinel.svelte';
  import ConfirmDeleteModal from '$lib/components/shared/ConfirmDeleteModal.svelte';
  import Spinner from '$lib/components/ui/Spinner.svelte';
  import * as m from '$paraglide/messages';
  import { assetDeleteError } from '$lib/library/deleteErrors';

  type LibraryAssetItem = components['schemas']['LibraryAssetItem'];
  type MediaKind = components['schemas']['MediaKind'];

  export interface MediaPickerSelection {
    media: components['schemas']['MediaOriginal'];
    assetRef: string;
    mediaType: string;
    /** Null when the asset has no valid protected-content preview; the draft row shows no thumb. */
    previewUrl: string | null;
    prompt?: string | null;
  }

  let {
    open,
    mediaTypes,
    modelInfo = null,
    mode = '',
    replacementIndex = null,
    onclose,
    onselect,
  }: {
    open: boolean;
    mediaTypes: readonly string[];
    modelInfo?: components['schemas']['ModelInfo'] | null;
    mode?: string;
    replacementIndex?: number | null;
    onclose: () => void;
    onselect: (selection: MediaPickerSelection) => void;
  } = $props();

  let activeTab = $state<'uploads' | 'generated'>('uploads');
  let activeMediaType = $state('image');
  let selectedItem = $state<LibraryAssetItem | null>(null);
  let uploadDeleteTarget = $state<LibraryAssetItem | null>(null);
  let confirming = $state(false);

  const queryClient = useQueryClient();
  const deleteUploadMut = createMutation(() => deleteAssetMutationOptions(queryClient));

  // Long-press timer for mobile upload deletion
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;

  /* ─── Data fetching ─── */
  // Both queries always enabled when the modal is open so tab-switching never
  // triggers a loading skeleton flash — data is already in cache.

  const availableMediaTypes = $derived(
    mediaTypes.filter((type): type is 'image' | 'video' => type === 'image' || type === 'video'),
  );

  $effect(() => {
    if (!availableMediaTypes.includes(activeMediaType as 'image' | 'video')) {
      activeMediaType = availableMediaTypes[0] ?? 'image';
    }
  });

  const uploadsQuery = createInfiniteQuery(() => ({
    ...libraryListInfiniteQueryOptions({
      source: 'upload',
      media_type: activeMediaType as MediaKind,
    }),
    enabled: open,
  }));

  const generatedQuery = createInfiniteQuery(() => ({
    ...libraryListInfiniteQueryOptions({
      source: 'output',
      media_type: activeMediaType as MediaKind,
    }),
    enabled: open,
  }));

  const uploadItems = $derived((uploadsQuery.data?.pages ?? []).flatMap((p) => p.items));
  const generatedItems = $derived((generatedQuery.data?.pages ?? []).flatMap((p) => p.items));
  const isImageOnly = $derived(
    availableMediaTypes.length === 1 && availableMediaTypes[0] === 'image',
  );

  /* ─── Confirm ─── */

  function violationFor(item: LibraryAssetItem): string | null {
    if (item.media.media_type === 'audio') return m.create_source_media_type_unsupported();
    const source = {
      assetRef: item.asset_ref,
      mediaType: item.media.media_type,
      media: item.media.original,
      available: true,
      previewUrl: null,
      label: null,
      role: null,
    };
    const sources = [...$generationStore.sourceMedia];
    if (replacementIndex === null) sources.push(source);
    else sources[replacementIndex] = source;
    return sourceMediaLimitViolation(source, modelInfo, mode, sources);
  }

  async function handleConfirm() {
    if (
      !selectedItem ||
      selectedItem.media.media_type === 'audio' ||
      confirming ||
      violationFor(selectedItem)
    )
      return;
    const item = selectedItem;
    const previewUrl = mediaFallbackSrc(item.media, 512);

    if (item.source === 'upload') {
      onselect({
        media: item.media.original,
        assetRef: item.asset_ref,
        mediaType: item.media.media_type,
        previewUrl,
      });
      return;
    }

    // Fetch the asset detail to auto-fill the prompt used to generate it.
    confirming = true;
    try {
      const detail = await queryClient.fetchQuery(libraryAssetQueryOptions(item.asset_ref));
      onselect({
        media: item.media.original,
        assetRef: item.asset_ref,
        mediaType: item.media.media_type,
        previewUrl,
        prompt: detail.prompt,
      });
    } catch {
      onselect({
        media: item.media.original,
        assetRef: item.asset_ref,
        mediaType: item.media.media_type,
        previewUrl,
      });
    } finally {
      confirming = false;
    }
  }

  /* ─── Upload deletion ─── */

  async function confirmUploadDelete() {
    if (!uploadDeleteTarget) return;
    const target = uploadDeleteTarget;
    try {
      await deleteUploadMut.mutateAsync(target.asset_ref);
      addToast({ type: 'success', message: m.upload_delete_success() });
      if (selectedItem?.asset_ref === target.asset_ref) {
        selectedItem = null;
      }
    } catch (error) {
      addToast({ type: 'error', message: assetDeleteError(error, m.upload_delete_error()) });
    } finally {
      uploadDeleteTarget = null;
    }
  }

  function startLongPress(item: LibraryAssetItem) {
    longPressTimer = setTimeout(() => {
      uploadDeleteTarget = item;
    }, 500);
  }

  function cancelLongPress() {
    if (longPressTimer !== null) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  /* ─── Keyboard handler ─── */

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') onclose();
  }

  onMount(() => {
    // Do NOT set document.body.style.overflow = 'hidden' — that removes the
    // scrollbar and causes a layout-shift flicker on open. The fixed backdrop
    // covers the full screen so background scrolling is effectively blocked.
    window.addEventListener('keydown', handleKeydown);
  });

  onDestroy(() => {
    window.removeEventListener('keydown', handleKeydown);
  });
</script>

<!-- Backdrop -->
<div
  class="fixed inset-0 z-50 flex flex-col justify-end bg-black/50 pb-[calc(56px+env(safe-area-inset-bottom))] md:items-center md:justify-center md:pb-0"
  onclick={(e) => {
    if (e.target === e.currentTarget) onclose();
  }}
  onkeydown={(e) => {
    if (e.target === e.currentTarget && e.key === 'Enter') onclose();
  }}
  role="presentation"
>
  <!--
    Panel.
    Mobile: h-[85svh] gives a DEFINITE height so that the internal flex-1
    on the content area correctly distributes remaining space and the footer
    button is always pinned to the bottom. max-h alone is not a definite
    height in CSS flex terms — flex-1 has nothing to fill, content expands
    to natural size, and overflow-hidden clips the footer.
    Desktop: md:h-auto md:max-h-[80vh] — the column-flex parent (fixed
    inset-0 → 100 vh) makes the panel's resolved height definite when
    content overflows, so flex-1 still works there.
  -->
  <div
    class="flex h-[85svh] w-full flex-col overflow-hidden rounded-t-2xl bg-surface
           md:h-auto md:max-h-[80vh] md:max-w-160 md:rounded-2xl"
    role="dialog"
    aria-modal="true"
    aria-label={isImageOnly ? 'Choose from library' : 'Choose source media from library'}
    tabindex="-1"
  >
    <!-- Header -->
    <div class="flex shrink-0 items-center justify-between border-b border-border px-5 py-4">
      <h2 class="text-sm font-semibold text-text">
        {isImageOnly ? 'Choose from Library' : 'Choose Source Media'}
      </h2>
      <button
        onclick={onclose}
        class="rounded-md p-1 text-text-muted transition-colors hover:text-text"
        aria-label="Close"
      >
        <X size={16} />
      </button>
    </div>

    <!-- Tab bar -->
    <div class="flex shrink-0 gap-1 border-b border-border px-5 py-2">
      {#each [['uploads', 'Uploads'], ['generated', 'Generated']] as [key, label] (key)}
        <button
          onclick={() => {
            activeTab = key as 'uploads' | 'generated';
            selectedItem = null;
          }}
          class="rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors
            {activeTab === key ? 'bg-accent/15 text-accent' : 'text-text-muted hover:text-text'}"
          role="tab"
          aria-selected={activeTab === key}
        >
          {label}
        </button>
      {/each}
    </div>

    {#if availableMediaTypes.length > 1}
      <div class="flex shrink-0 gap-1 border-b border-border px-5 py-2">
        {#each availableMediaTypes as mediaType (mediaType)}
          <button
            onclick={() => {
              activeMediaType = mediaType;
              selectedItem = null;
            }}
            class="rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors
              {activeMediaType === mediaType
              ? 'bg-accent/15 text-accent'
              : 'text-text-muted hover:text-text'}"
          >
            {mediaType}
          </button>
        {/each}
      </div>
    {/if}

    <!-- Content area: scrollable, min-h-0 lets flex-1 shrink below content size -->
    <div class="min-h-0 flex-1 overflow-y-auto p-4">
      {#if activeTab === 'uploads'}
        {#if uploadsQuery.isLoading}
          <div class="grid grid-cols-3 gap-2 md:grid-cols-4">
            {#each Array(12) as _, i (i)}
              <div class="aspect-square animate-pulse rounded-lg bg-bg"></div>
            {/each}
          </div>
        {:else if uploadsQuery.isLoadingError}
          {@render loadFailed(uploadsQuery)}
        {:else if uploadItems.length === 0}
          <div class="flex flex-col items-center justify-center py-12 text-center">
            <p class="text-sm text-text-dim">No uploads yet</p>
            <p class="mt-1 text-xs text-text-muted">
              Upload a compatible file using the drop zone above
            </p>
          </div>
        {:else}
          <div class="grid grid-cols-3 gap-2 md:grid-cols-4">
            {#each uploadItems as item (item.asset_ref)}
              {@const isSelected = selectedItem?.asset_ref === item.asset_ref}
              {@const violation = violationFor(item)}
              <div
                class="group relative aspect-square overflow-hidden rounded-lg border-2 transition-colors disabled:opacity-40
                  {isSelected ? 'border-accent' : 'border-transparent hover:border-border-active'}"
              >
                <button
                  disabled={violation !== null}
                  title={violation ?? undefined}
                  onclick={() => (selectedItem = isSelected ? null : item)}
                  ontouchstart={() => {
                    if (!$isDesktop) startLongPress(item);
                  }}
                  ontouchend={cancelLongPress}
                  ontouchmove={cancelLongPress}
                  ontouchcancel={cancelLongPress}
                  class="h-full w-full disabled:opacity-40"
                  aria-pressed={isSelected}
                  aria-label={m.imagepicker_upload_label({
                    name: assetLabel(item, m.imagepicker_upload_unnamed()),
                  })}
                >
                  <Media
                    media={item.media}
                    alt={assetLabel(item, '')}
                    sizes="(max-width: 768px) 33vw, 25vw"
                    class="h-full w-full object-cover"
                  />
                  {#if violation}<span
                      class="absolute inset-x-0 bottom-0 bg-bg/90 p-1 text-[10px] text-warning"
                      >{violation}</span
                    >{/if}
                  {#if isSelected}
                    <div class="absolute inset-0 flex items-center justify-center bg-accent/20">
                      <Check size={20} class="text-accent" />
                    </div>
                  {/if}
                </button>

                <!-- Desktop hover trash icon -->
                {#if $isDesktop}
                  <button
                    onclick={(e) => {
                      e.stopPropagation();
                      uploadDeleteTarget = item;
                    }}
                    class="absolute right-1 top-1 hidden h-6 w-6 items-center justify-center rounded-md bg-black/60 text-white opacity-0 transition-opacity group-hover:flex group-hover:opacity-100"
                    aria-label={m.common_delete()}
                  >
                    <Trash2 size={12} />
                  </button>
                {/if}
              </div>
            {/each}
          </div>

          <InfiniteScrollSentinel
            onVisible={() => {
              if (uploadsQuery.hasNextPage && !uploadsQuery.isFetchingNextPage) {
                uploadsQuery.fetchNextPage();
              }
            }}
            disabled={autoPagingBlocked(uploadsQuery)}
          />
          {@render refreshFailed(uploadsQuery)}

          {#if uploadsQuery.isFetchingNextPage}
            <div class="flex justify-center py-3">
              <Spinner size="sm" />
            </div>
          {/if}
        {/if}
      {:else}
        <!-- Generated tab -->
        {#if generatedQuery.isLoading}
          <div class="grid grid-cols-3 gap-2 md:grid-cols-4">
            {#each Array(12) as _, i (i)}
              <div class="aspect-square animate-pulse rounded-lg bg-bg"></div>
            {/each}
          </div>
        {:else if generatedQuery.isLoadingError}
          {@render loadFailed(generatedQuery)}
        {:else if generatedItems.length === 0}
          <div class="flex flex-col items-center justify-center py-12 text-center">
            <p class="text-sm text-text-dim">No generated media yet</p>
            <p class="mt-1 text-xs text-text-muted">Create your first item to see it here</p>
          </div>
        {:else}
          <div class="grid grid-cols-3 gap-2 md:grid-cols-4">
            {#each generatedItems as item (item.asset_ref)}
              {@const isSelected = selectedItem?.asset_ref === item.asset_ref}
              {@const violation = violationFor(item)}
              <button
                disabled={violation !== null}
                title={violation ?? undefined}
                onclick={() => (selectedItem = isSelected ? null : item)}
                class="group relative aspect-square overflow-hidden rounded-lg border-2 transition-colors disabled:opacity-40
                  {isSelected ? 'border-accent' : 'border-transparent hover:border-border-active'}"
                aria-pressed={isSelected}
                aria-label={isImageOnly ? 'Generated image' : 'Generated media'}
              >
                <Media
                  media={item.media}
                  alt=""
                  sizes="(max-width: 768px) 33vw, 25vw"
                  class="h-full w-full object-cover"
                />
                {#if violation}<span
                    class="absolute inset-x-0 bottom-0 bg-bg/90 p-1 text-[10px] text-warning"
                    >{violation}</span
                  >{/if}
                {#if isSelected}
                  <div class="absolute inset-0 flex items-center justify-center bg-accent/20">
                    <Check size={20} class="text-accent" />
                  </div>
                {/if}
              </button>
            {/each}
          </div>

          <InfiniteScrollSentinel
            onVisible={() => {
              if (generatedQuery.hasNextPage && !generatedQuery.isFetchingNextPage) {
                generatedQuery.fetchNextPage();
              }
            }}
            disabled={autoPagingBlocked(generatedQuery)}
          />
          {@render refreshFailed(generatedQuery)}

          {#if generatedQuery.isFetchingNextPage}
            <div class="flex justify-center py-3">
              <Spinner size="sm" />
            </div>
          {/if}
        {/if}
      {/if}
    </div>

    <!-- Footer: confirm button — always visible because panel has definite height -->
    <div class="shrink-0 border-t border-border px-5 py-4">
      <button
        onclick={handleConfirm}
        disabled={!selectedItem || confirming || violationFor(selectedItem) !== null}
        class="w-full rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors
          {selectedItem && !confirming
          ? 'bg-accent text-white hover:bg-accent/90'
          : 'cursor-not-allowed bg-surface text-text-dim'}"
      >
        {confirming ? 'Loading…' : isImageOnly ? 'Use Selected Image' : 'Add Selected Media'}
      </button>
    </div>
  </div>
</div>

{#if uploadDeleteTarget}
  <ConfirmDeleteModal
    title={m.upload_delete_title()}
    message={m.upload_delete_confirm_text()}
    isPending={deleteUploadMut.isPending}
    onconfirm={confirmUploadDelete}
    oncancel={() => (uploadDeleteTarget = null)}
  />
{/if}

{#snippet loadFailed(query: typeof uploadsQuery)}
  <div role="alert" class="py-12 text-center text-sm">
    <p>{m.library_load_error()}</p>
    <button
      type="button"
      class="mt-2 font-medium text-accent hover:underline"
      onclick={() => void query.refetch()}>{m.studio_retry()}</button
    >
  </div>
{/snippet}

{#snippet refreshFailed(query: typeof uploadsQuery)}
  {#if query.isRefetchError || query.isFetchNextPageError}
    <p role="status" class="py-3 text-center text-sm text-warning">
      {m.studio_refresh_error()}
      <button
        type="button"
        class="font-medium text-accent hover:underline"
        onclick={() => void (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch())}
        >{m.studio_retry()}</button
      >
    </p>
  {/if}
{/snippet}
