<script lang="ts">
  import { autoPagingBlocked } from '$lib/queries/pagination';
  import { ROUTES } from '$lib/utils/routes';
  import { onDestroy, untrack } from 'svelte';
  import { SvelteURLSearchParams } from 'svelte/reactivity';
  import { page } from '$app/stores';
  import { goto } from '$app/navigation';
  import {
    createInfiniteQuery,
    createMutation,
    createQuery,
    useQueryClient,
  } from '@tanstack/svelte-query';
  import { CheckSquare, Search, Upload as UploadIcon } from '@lucide/svelte';
  import {
    libraryListInfiniteQueryOptions,
    libraryAssetQueryOptions,
    deleteAssetMutationOptions,
    invalidateAfterUpload,
    projectsListQueryOptions,
    tagsListQueryOptions,
    type LibraryListParams,
  } from '$lib/queries/library';
  import { storageStatsQueryOptions } from '$lib/queries/storage';
  import { providersQueryOptions } from '$lib/queries/providers';
  import { enabledModes, enabledRoles } from '$lib/utils/generationModes';
  import { createLibraryActionDeps } from '$lib/components/library/actionDeps';
  import { uploadMedia } from '$lib/api/upload';
  import { ApiRequestError } from '$lib/api/errors';
  import { addToast } from '$lib/stores/toasts';
  import {
    ACCEPTED_IMAGE_TYPES,
    ACCEPTED_VIDEO_TYPES,
    MAX_UPLOAD_BYTES_BY_KIND,
  } from '$lib/utils/constants';
  import { activeProject } from '$lib/stores/activeProject.svelte';
  import { inheritProjectForUpload } from '$lib/services/projectInheritance';
  import AssetGrid from '$lib/components/library/AssetGrid.svelte';
  import LibraryTabs, { type LibraryTab } from '$lib/components/library/LibraryTabs.svelte';
  import LibraryFilterBar, {
    type LibraryMediaFilter,
  } from '$lib/components/library/LibraryFilterBar.svelte';
  import AssetDetailsSheet from '$lib/components/library/AssetDetailsSheet.svelte';
  import ConfirmDeleteModal from '$lib/components/shared/ConfirmDeleteModal.svelte';
  import SelectionToolbar from '$lib/components/library/SelectionToolbar.svelte';
  import TagPickerSheet from '$lib/components/library/TagPickerSheet.svelte';
  import { LibrarySelection } from '$lib/components/library/selection.svelte';
  import { appDisplayName } from '$lib/stores/product';
  import Spinner from '$lib/components/ui/Spinner.svelte';
  import { mediaFallbackSrc } from '$lib/media/mediaHelpers';
  import { assetDeleteError } from '$lib/library/deleteErrors';
  import type { components } from '$lib/api/types';
  import * as m from '$paraglide/messages';

  type LibraryAssetItem = components['schemas']['LibraryAssetItem'];
  type LibrarySort = components['schemas']['LibrarySort'];

  const ACCEPTED_TYPES = [...ACCEPTED_IMAGE_TYPES, ...ACCEPTED_VIDEO_TYPES];

  let appTitle = $derived($appDisplayName);

  /* ─── URL-driven filter state ─── */

  function tabFromUrl(url: URL): LibraryTab {
    if (url.searchParams.get('favorite') === 'true') return 'favorites';
    const source = url.searchParams.get('source');
    if (source === 'output') return 'generated';
    if (source === 'upload') return 'uploads';
    return 'all';
  }

  function mediaFilterFromUrl(url: URL): LibraryMediaFilter {
    const media = url.searchParams.get('media');
    return media === 'image' || media === 'video' || media === 'audio' ? media : 'all';
  }

  function sortFromUrl(url: URL): LibrarySort {
    const sort = url.searchParams.get('sort');
    return sort === 'oldest' || sort === 'expiring_soon' ? sort : 'newest';
  }

  // The URL is the Library's single source of truth. Derived state also makes browser
  // Back/Forward restore filters without keeping a second local copy in sync.
  let tab = $derived<LibraryTab>(tabFromUrl($page.url));
  let mediaFilter = $derived<LibraryMediaFilter>(mediaFilterFromUrl($page.url));
  let selectedModel = $derived<string | null>($page.url.searchParams.get('model'));
  let activeProjectId = $derived<string | null>($page.url.searchParams.get('project'));
  let activeTagId = $derived<string | null>($page.url.searchParams.get('tag'));
  let expiring = $derived($page.url.searchParams.get('expiring') === 'true');
  let sort = $derived<LibrarySort>(sortFromUrl($page.url));
  let urlSearch = $derived($page.url.searchParams.get('query') ?? '');

  function updateUrl(updates: Record<string, string | null>) {
    const params = new SvelteURLSearchParams($page.url.searchParams);
    for (const [key, value] of Object.entries(updates)) {
      if (value === null || value === '') params.delete(key);
      else params.set(key, value);
    }
    const qs = params.toString();
    goto(qs ? `?${qs}` : $page.url.pathname, {
      replaceState: true,
      keepFocus: true,
      noScroll: true,
    });
  }

  function handleTabChange(next: LibraryTab) {
    selection.clearForFilterChange();
    updateUrl({
      source: next === 'generated' ? 'output' : next === 'uploads' ? 'upload' : null,
      favorite: next === 'favorites' ? 'true' : null,
    });
  }

  function handleMediaFilterChange(next: LibraryMediaFilter) {
    selection.clearForFilterChange();
    updateUrl({ media: next === 'all' ? null : next });
  }

  function handleModelChange(next: string | null) {
    selection.clearForFilterChange();
    updateUrl({ model: next });
  }

  function handleTagChange(tagId: string | null) {
    selection.clearForFilterChange();
    updateUrl({ tag: tagId });
  }

  function handleExpiringChange(checked: boolean) {
    selection.clearForFilterChange();
    updateUrl({ expiring: checked ? 'true' : null });
  }

  function handleSortChange(next: LibrarySort) {
    selection.clearForFilterChange();
    updateUrl({ sort: next === 'newest' ? null : next });
  }

  function resetFilters() {
    selection.clearForFilterChange();
    if (searchTimer) {
      clearTimeout(searchTimer);
      searchTimer = null;
    }
    searchValue = '';
    // `goto` updates the URL asynchronously. Clear the cross-route hand-off now so
    // an upload started immediately after reset cannot inherit the just-cleared project.
    activeProject.set(null);
    updateUrl({
      source: null,
      favorite: null,
      media: null,
      model: null,
      project: null,
      tag: null,
      query: null,
      expiring: null,
      sort: null,
    });
  }

  /* ─── Debounced server-side search ─── */

  let searchValue = $state('');
  let lastUrlSearch = $state('');
  let searchTimer: ReturnType<typeof setTimeout> | null = null;

  $effect(() => {
    if (urlSearch !== lastUrlSearch) {
      lastUrlSearch = urlSearch;
      searchValue = urlSearch;
    }
  });

  function scheduleSearch(event: Event) {
    searchValue = (event.currentTarget as HTMLInputElement).value;
    selection.clearForFilterChange();
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      updateUrl({ query: searchValue.trim() || null });
      searchTimer = null;
    }, 300);
  }

  onDestroy(() => {
    if (searchTimer) clearTimeout(searchTimer);
  });

  /* ─── Data fetching ─── */

  const listParams = $derived<LibraryListParams>({
    source: tab === 'generated' ? 'output' : tab === 'uploads' ? 'upload' : null,
    favorite: tab === 'favorites' ? true : null,
    media_type: mediaFilter === 'all' ? null : mediaFilter,
    model: selectedModel,
    project_id: activeProjectId,
    tag_id: activeTagId,
    query: urlSearch || null,
    expiring: expiring || null,
    sort,
  });

  const libraryQuery = createInfiniteQuery(() => libraryListInfiniteQueryOptions(listParams));
  const statsQuery = createQuery(() => storageStatsQueryOptions());
  const projectsQuery = createQuery(() => projectsListQueryOptions());
  const tagsQuery = createQuery(() => tagsListQueryOptions());
  const providersQuery = createQuery(() => providersQueryOptions());
  const availableModes = $derived(enabledModes(providersQuery.data));
  const availableRoles = $derived(enabledRoles(providersQuery.data));
  const providersReady = $derived(providersQuery.data !== undefined || !providersQuery.isLoading);

  const allItems = $derived((libraryQuery.data?.pages ?? []).flatMap((p) => p.items));
  const availableModels = $derived(
    Array.from(
      new Set(allItems.map((item) => item.model).filter((model): model is string => !!model)),
    ).sort(),
  );

  const hasActiveFilters = $derived(
    tab !== 'all' ||
      mediaFilter !== 'all' ||
      !!selectedModel ||
      !!activeProjectId ||
      !!activeTagId ||
      !!urlSearch ||
      expiring ||
      sort !== 'newest',
  );

  $effect(() => {
    activeProject.set(activeProjectId);
  });

  /* ─── Cross-page selection ─── */

  const selection = new LibrarySelection();
  let bulkErrorRefs = $state<Set<string>>(new Set());
  let lastFilterKey = $state<string | null>(null);
  const filterKey = $derived(
    `${tab}|${mediaFilter}|${selectedModel ?? ''}|${activeProjectId ?? ''}|${activeTagId ?? ''}|${urlSearch}|${expiring}|${sort}`,
  );
  const selectedRefs = $derived([...selection.refs]);
  const selectedItems = $derived(allItems.filter((item) => selection.refs.has(item.asset_ref)));

  $effect(() => {
    if (lastFilterKey !== null && lastFilterKey !== filterKey) {
      selection.clearForFilterChange();
      bulkErrorRefs = new Set();
    }
    lastFilterKey = filterKey;
  });

  function toggleSelection(item: LibraryAssetItem) {
    selection.toggle(item.asset_ref);
    bulkErrorRefs = new Set([...bulkErrorRefs].filter((ref) => ref !== item.asset_ref));
  }

  /* ─── Selection / detail sheets ─── */

  interface ViewerRequest {
    assetRef: string;
    rename?: boolean;
    frameExtraction?: boolean;
    jobIdHint?: string | null;
  }

  let viewerRequest = $state<ViewerRequest | null>(null);
  // Fullscreen and mute are page-owned (not sheet-local) because `{#key viewerRequest.assetRef}`
  // below remounts AssetDetailsSheet on every prev/next; sheet-local state would reset each time.
  let viewerFullscreen = $state(false);
  let viewerMuted = $state(true);
  let deleteTarget = $state<LibraryAssetItem | null>(null);
  let showTagManager = $state(false);

  const queryClient = useQueryClient();
  const deleteMutation = createMutation(() => deleteAssetMutationOptions(queryClient));

  const actionDeps = createLibraryActionDeps(() => providersQuery.data, queryClient);

  function openViewerForItem(
    item: LibraryAssetItem,
    options: Omit<ViewerRequest, 'assetRef' | 'jobIdHint'> = {},
  ) {
    viewerRequest = {
      assetRef: item.asset_ref,
      jobIdHint: item.output_count && item.output_count > 1 ? (item.job_id ?? null) : null,
      ...options,
    };
  }

  function handleLoadMore() {
    if (libraryQuery.hasNextPage && !libraryQuery.isFetchingNextPage) {
      libraryQuery.fetchNextPage();
    }
  }

  // Grid prev/next is page-owned: the sheet only requests a direction, the page resolves it
  // against `allItems` and builds the neighbor's full ViewerRequest (so jobIdHint stays correct).
  const viewerIndex = $derived.by(() => {
    const assetRef = viewerRequest?.assetRef;
    return assetRef ? allItems.findIndex((item) => item.asset_ref === assetRef) : -1;
  });
  const hasPrevItem = $derived(viewerIndex > 0);
  const hasNextItem = $derived(
    viewerIndex >= 0 && (viewerIndex < allItems.length - 1 || libraryQuery.hasNextPage),
  );

  // Keyed on the neighbors' asset_refs (a string), not on `allItems`/`viewerIndex` identity (see
  // fix-review D3): a refetch that leaves the actual neighbor pair unchanged must not redo this
  // work every time. `neighborKey` is the sole tracked dependency; the rest is read via
  // `untrack` so recomputing it can't reintroduce an identity dependency.
  const neighborKey = $derived.by(() => {
    if (viewerIndex < 0) return '';
    return [allItems[viewerIndex - 1], allItems[viewerIndex + 1]]
      .filter((item): item is LibraryAssetItem => !!item && item.media.media_type !== 'video')
      .map((item) => item.asset_ref)
      .join('|');
  });

  // When the viewer is open, warm immediate image neighbors at the detail and md-preview
  // layers. Videos deliberately skip this: their poster already covers navigation and their
  // originals must never become speculative grid traffic.
  $effect(() => {
    const key = neighborKey;
    if (!key) return;

    const neighbors = untrack(() =>
      [allItems[viewerIndex - 1], allItems[viewerIndex + 1]].filter(
        (item): item is LibraryAssetItem => !!item && item.media.media_type !== 'video',
      ),
    );

    const previews: HTMLImageElement[] = [];
    for (const neighbor of neighbors) {
      // The production QueryClient always exposes prefetchQuery. The guard also keeps shallow
      // test doubles (which only model the mutations used by their scenario) harmless.
      if (typeof queryClient.prefetchQuery === 'function') {
        void queryClient
          .prefetchQuery(libraryAssetQueryOptions(neighbor.asset_ref))
          .catch(() => undefined);
      }
      const previewSrc = mediaFallbackSrc(neighbor.media, 512);
      if (previewSrc && typeof Image !== 'undefined') {
        const preview = new Image();
        preview.src = previewSrc;
        previews.push(preview);
      }
    }

    return () => {
      for (const preview of previews) {
        preview.onload = null;
        preview.onerror = null;
      }
    };
  });

  let navigating = $state(false);

  async function handleViewerNavigate(direction: 'prev' | 'next') {
    if (viewerIndex < 0 || navigating) return;
    const targetIndex = direction === 'prev' ? viewerIndex - 1 : viewerIndex + 1;
    let target = allItems[targetIndex];

    // Prefetch a page ahead of time so the neighbor is already loaded by the time
    // navigation actually reaches the tail of the currently-loaded items.
    if (
      target &&
      targetIndex >= allItems.length - 3 &&
      libraryQuery.hasNextPage &&
      !libraryQuery.isFetchingNextPage
    ) {
      libraryQuery.fetchNextPage();
    }

    // Tapping Next directly on the last loaded item: resolve the page it needs instead
    // of relying on `allItems` to have recomputed from the fetch above.
    if (!target && direction === 'next' && libraryQuery.hasNextPage) {
      navigating = true;
      try {
        const result = await libraryQuery.fetchNextPage();
        const items = (result.data?.pages ?? []).flatMap((p) => p.items);
        target = items[targetIndex];
      } finally {
        navigating = false;
      }
    }

    if (target) openViewerForItem(target);
  }

  async function confirmCardDelete() {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.asset_ref);
      addToast({ type: 'success', message: m.library_delete_success() });
    } catch (error) {
      addToast({ type: 'error', message: assetDeleteError(error) });
    } finally {
      deleteTarget = null;
    }
  }

  /* ─── Upload ─── */

  let uploading = $state(false);
  let fileInput: HTMLInputElement;

  async function handleFileChange(e: Event) {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;

    if (!ACCEPTED_TYPES.includes(file.type)) {
      addToast({ type: 'error', message: m.upload_accepted_types_video() });
      if (fileInput) fileInput.value = '';
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES_BY_KIND.image && file.type.startsWith('image/')) {
      addToast({ type: 'error', message: m.library_upload_too_large() });
      if (fileInput) fileInput.value = '';
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES_BY_KIND.video && file.type.startsWith('video/')) {
      addToast({ type: 'error', message: m.library_upload_too_large() });
      if (fileInput) fileInput.value = '';
      return;
    }

    const projectId = activeProject.id;
    uploading = true;
    try {
      const upload = await uploadMedia(file);
      // Assignment is metadata convenience; an otherwise successful upload remains successful.
      try {
        await inheritProjectForUpload(upload.id, projectId);
      } catch {
        // The normal Library invalidation below makes a later retry/refetch safe.
      }
      invalidateAfterUpload(queryClient);
      addToast({ type: 'success', message: m.library_upload_success() });
    } catch (err) {
      const message = err instanceof ApiRequestError ? err.message : m.library_upload_error();
      addToast({ type: 'error', message });
    } finally {
      uploading = false;
      if (fileInput) fileInput.value = '';
    }
  }
</script>

<svelte:head>
  <title>{m.library_title()} — {appTitle}</title>
</svelte:head>

<div class="min-w-0 space-y-4 p-4 md:p-0">
  <!-- Header -->
  <div class="flex items-center justify-between gap-3">
    <div>
      <h1 class="text-lg font-semibold text-text">{m.library_title()}</h1>
      {#if statsQuery.data}
        <p class="text-xs text-text-dim">
          {statsQuery.data.upload_count}
          {m.library_stats_uploads()} · {statsQuery.data.total_mb.toFixed(1)} MB
        </p>
      {/if}
    </div>
    <button
      onclick={() => fileInput.click()}
      disabled={uploading}
      class="flex shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent/90 disabled:opacity-50"
    >
      <UploadIcon size={14} />
      {uploading ? m.create_uploading() : m.library_upload_cta()}
    </button>
    <input
      bind:this={fileInput}
      type="file"
      accept={ACCEPTED_TYPES.join(',')}
      class="hidden"
      onchange={handleFileChange}
    />
  </div>

  <div class="flex flex-wrap items-center gap-2">
    <div class="min-w-44 flex-1 md:max-w-sm">
      <label class="sr-only" for="library-search">{m.library_search_placeholder()}</label>
      <div class="relative">
        <Search
          size={15}
          class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-dim"
        />
        <input
          id="library-search"
          value={searchValue}
          oninput={scheduleSearch}
          placeholder={m.library_search_placeholder()}
          class="w-full rounded-xl border border-border bg-surface py-2 pl-9 pr-3 text-xs text-text outline-none transition-colors placeholder:text-text-dim focus:border-accent"
        />
      </div>
    </div>
    <select
      value={sort}
      onchange={(event) =>
        handleSortChange((event.currentTarget as HTMLSelectElement).value as LibrarySort)}
      aria-label={m.library_sort()}
      class="rounded-xl border border-border bg-surface px-3 py-2 text-xs font-medium text-text-muted"
    >
      <option value="newest">{m.library_sort_newest()}</option>
      <option value="oldest">{m.library_sort_oldest()}</option>
      <option value="expiring_soon">{m.library_sort_expiring()}</option>
    </select>
  </div>

  <LibraryTabs
    active={tab}
    onchange={handleTabChange}
    {expiring}
    onExpiringChange={handleExpiringChange}
  />

  <div class="flex flex-wrap items-center gap-2">
    <LibraryFilterBar
      {mediaFilter}
      onMediaFilterChange={handleMediaFilterChange}
      models={availableModels}
      {selectedModel}
      onModelChange={handleModelChange}
      tags={tagsQuery.data?.items ?? []}
      selectedTagId={activeTagId}
      onTagChange={handleTagChange}
      onManageTags={() => (showTagManager = true)}
    />
    {#if allItems.length > 0}
      <button
        type="button"
        onclick={() => selection.selectPage(allItems.map((item) => item.asset_ref))}
        class="flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium text-text-muted hover:bg-surface-hover hover:text-text"
      >
        <CheckSquare size={14} />
        {m.library_select_page()}
      </button>
    {/if}
    <span class="ml-auto shrink-0 text-xs text-text-dim">
      {allItems.length}
      {m.library_loaded()}{libraryQuery.hasNextPage ? '+' : ''}
    </span>
  </div>

  {#if libraryQuery.isLoading}
    <div class="grid grid-cols-2 gap-2 md:grid-cols-[repeat(auto-fill,minmax(180px,1fr))]">
      {#each Array(8) as _, i (i)}
        <div class="aspect-square animate-pulse rounded-xl bg-surface"></div>
      {/each}
    </div>
  {:else if libraryQuery.isLoadingError}
    <div
      class="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-surface/50 py-20"
    >
      <p class="text-sm text-danger">{m.library_load_error()}</p>
      <button
        onclick={() => libraryQuery.refetch()}
        class="mt-2 text-sm font-medium text-accent hover:underline"
      >
        {m.common_retry()}
      </button>
    </div>
  {:else if allItems.length === 0}
    <div
      class="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-surface/50 py-20"
    >
      <p class="text-sm text-text-dim">
        {#if urlSearch}
          {m.library_search_empty()}
        {:else if activeTagId}
          {m.library_tag_empty_filter()}
        {:else if activeProjectId}
          {m.library_project_empty()}
        {:else if expiring}
          {m.library_expiring_empty_filter()}
        {:else if tab === 'favorites'}
          {m.library_empty_favorites()}
        {:else if tab === 'uploads'}
          {m.library_empty_uploads()}
        {:else if tab === 'generated'}
          {m.library_empty_generated()}
        {:else}
          {m.library_empty_all()}
        {/if}
      </p>
      {#if hasActiveFilters}
        <button onclick={resetFilters} class="mt-2 text-sm font-medium text-accent hover:underline">
          {m.library_reset_filters()}
        </button>
      {:else}
        <a href={ROUTES.create} class="mt-2 text-sm font-medium text-accent hover:underline">
          {m.library_start_creating()}
        </a>
      {/if}
    </div>
  {:else}
    <AssetGrid
      items={allItems}
      onCardClick={(item) => openViewerForItem(item)}
      onCardDelete={(item) => (deleteTarget = item)}
      onCardRename={(item) => openViewerForItem(item, { rename: true })}
      onCardExtractFrame={(item) => openViewerForItem(item, { frameExtraction: true })}
      onCardViewSettings={(item) => openViewerForItem(item)}
      onLoadMore={handleLoadMore}
      loadMoreDisabled={autoPagingBlocked(libraryQuery)}
      selectionActive={selection.active}
      selectedRefs={selection.refs}
      {bulkErrorRefs}
      onToggleSelect={toggleSelection}
      {availableModes}
      {availableRoles}
      {providersReady}
      {actionDeps}
    />

    {#if libraryQuery.isRefetchError || libraryQuery.isFetchNextPageError}
      <p role="status" class="py-4 text-center text-sm text-warning">
        {m.studio_refresh_error()}
        <button
          type="button"
          class="font-medium text-accent hover:underline"
          onclick={() =>
            void (libraryQuery.isFetchNextPageError
              ? libraryQuery.fetchNextPage()
              : libraryQuery.refetch())}>{m.studio_retry()}</button
        >
      </p>
    {/if}
    {#if libraryQuery.isFetchingNextPage}
      <div class="flex justify-center py-4">
        <Spinner size="md" />
      </div>
    {:else if !libraryQuery.hasNextPage && allItems.length > 0}
      <p class="py-4 text-center text-xs text-text-dim">{m.library_all_caught_up()}</p>
    {/if}
  {/if}
</div>

{#if selection.active}
  <SelectionToolbar
    {selectedItems}
    {selectedRefs}
    projects={projectsQuery.data?.items ?? []}
    onclear={() => {
      selection.clear();
      bulkErrorRefs = new Set();
    }}
    onoffenders={(refs) => (bulkErrorRefs = new Set(refs))}
    onTagDeleted={(tagId) => {
      if (tagId === activeTagId) handleTagChange(null);
    }}
  />
{/if}

{#if viewerRequest}
  <!-- `{#key}` remounts the sheet on every asset_ref change (its internal selection is
       untracked at mount, so a fresh mount is how it picks up a new starting asset). Svelte
       destroys the outgoing branch before creating the incoming one here because there is no
       transition on this block — that ordering is what lets onDestroy's body.style.overflow
       reset and the new onMount's `'hidden'` set land in the correct sequence. Adding a
       transition would interleave them and silently leave the body scrollable. -->
  {#key viewerRequest.assetRef}
    <AssetDetailsSheet
      assetRef={viewerRequest.assetRef}
      jobIdHint={viewerRequest.jobIdHint}
      startInRename={viewerRequest.rename ?? false}
      startFrameExtraction={viewerRequest.frameExtraction ?? false}
      onclose={() => {
        viewerRequest = null;
        viewerFullscreen = false;
        viewerMuted = true;
      }}
      onnavigate={handleViewerNavigate}
      hasPrev={hasPrevItem}
      hasNext={hasNextItem}
      fullscreen={viewerFullscreen}
      onfullscreenchange={(value) => (viewerFullscreen = value)}
      muted={viewerMuted}
      onmutedchange={(value) => (viewerMuted = value)}
    />
  {/key}
{/if}

{#if showTagManager}
  <TagPickerSheet
    onclose={() => (showTagManager = false)}
    onTagDeleted={(tagId) => {
      if (tagId === activeTagId) handleTagChange(null);
    }}
  />
{/if}

{#if deleteTarget}
  <ConfirmDeleteModal
    title={m.library_delete_title()}
    message={m.library_delete_confirm_text()}
    isPending={deleteMutation.isPending}
    onconfirm={confirmCardDelete}
    oncancel={() => (deleteTarget = null)}
  />
{/if}
