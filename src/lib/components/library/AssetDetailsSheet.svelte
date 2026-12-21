<script lang="ts">
  import { onMount, onDestroy, untrack } from 'svelte';
  import { createQuery, createMutation, useQueryClient } from '@tanstack/svelte-query';
  import {
    X,
    Check,
    ChevronDown,
    ChevronRight,
    ChevronLeft,
    Pencil,
    Download,
    Share,
    Video,
    Pin,
    Maximize2,
    Minimize2,
    MessageSquareWarning,
  } from '@lucide/svelte';
  import {
    libraryAssetQueryOptions,
    libraryGroupQueryOptions,
    libraryKeys,
    renameMutationOptions,
    deleteAssetMutationOptions,
    projectAssignmentMutationOptions,
    projectsListQueryOptions,
    favoriteMutationOptions,
  } from '$lib/queries/library';
  import { providersQueryOptions } from '$lib/queries/providers';
  import { enabledModes, enabledRoles } from '$lib/utils/generationModes';
  import {
    resolveLibraryAction,
    libraryActionLabel,
    filterVisibleLibraryActions,
    canUseLibraryReference,
  } from './actions';
  import { createLibraryActionDeps } from './actionDeps';
  import { createActionController } from './actionController.svelte';
  import { resolveSaveCapabilities, type SaveCapability } from '$lib/media/save';
  import { prewarmMedia, prewarmMediaWithSignal } from '$lib/media/save/prewarm';
  import Spinner from '$lib/components/ui/Spinner.svelte';
  import { parseAssetRef } from '$lib/utils/assetRef';
  import { assetFilename, assetLabel } from '$lib/utils/assetName';
  import { isDesktop } from '$lib/utils/breakpoints';
  import { timeAgo, timeUntil, formatAspectRatio } from '$lib/utils/format';
  import { EXPIRES_SOON_MS } from '$lib/utils/constants';
  import MediaImage from '$lib/media/MediaImage.svelte';
  import ProgressiveImage from '$lib/media/ProgressiveImage.svelte';
  import VideoStage from '$lib/media/VideoStage.svelte';
  import AudioPlayer from '$lib/components/media/AudioPlayer.svelte';
  import { posterSrc } from '$lib/media';
  import ConfirmDeleteModal from '$lib/components/shared/ConfirmDeleteModal.svelte';
  import FrameExtractModal from '$lib/components/frames/FrameExtractModal.svelte';
  import TagChipEditor from '$lib/components/library/TagChipEditor.svelte';
  import LineagePanel from '$lib/components/library/LineagePanel.svelte';
  import { swipeNavigation } from '$lib/utils/swipeNavigation';
  import { addToast } from '$lib/stores/toasts';
  import * as m from '$paraglide/messages';
  import type { components } from '$lib/api/types';
  import { feedbackDialog, openFeedbackDialog } from '$lib/stores/feedbackDialog.svelte';
  import { assetDeleteError } from '$lib/library/deleteErrors';
  import { ApiRequestError } from '$lib/api/errors';
  import CastHoldersList from './CastHoldersList.svelte';
  import { isCapabilityAvailable, studioCapability } from '$lib/product/capabilities';

  type LibraryGroupDetail = components['schemas']['LibraryGroupDetail'];
  type LibraryOutputItem = components['schemas']['LibraryOutputItem'];

  let {
    assetRef,
    onclose,
    startInRename = false,
    startFrameExtraction = false,
    jobIdHint = null,
    onnavigate,
    hasPrev = false,
    hasNext = false,
    fullscreen = false,
    onfullscreenchange,
    muted = true,
    onmutedchange,
  }: {
    assetRef: string;
    onclose: () => void;
    /** Opens the sheet directly in rename mode once detail data has loaded. */
    startInRename?: boolean;
    /** Opens the selected video's frame extractor once its current detail is available. */
    startFrameExtraction?: boolean;
    /** Eagerly loads siblings for a multi-output card while its asset detail loads. */
    jobIdHint?: string | null;
    /** Grid prev/next navigation is page-owned — the sheet only requests a direction. */
    onnavigate?: (direction: 'prev' | 'next') => void;
    hasPrev?: boolean;
    hasNext?: boolean;
    /** Fullscreen is page-owned so it survives the `{#key}` remount on prev/next. */
    fullscreen?: boolean;
    /** Required (not optional, matching `onclose`) — an omitted wiring here would render a
     * fullscreen toggle button that silently does nothing instead of failing to compile. */
    onfullscreenchange: (value: boolean) => void;
    /** Mute is page-owned for the same reason as fullscreen — see above. */
    muted?: boolean;
    /** Required for the same reason as `onfullscreenchange` — see above. An optional default
     * here would let VideoStage's mute button render as a control that can never change
     * anything, which is worse than a compile error (see fix-video-stage-review.md §3). */
    onmutedchange: (value: boolean) => void;
  } = $props();

  // This is the canonical selection for the viewer's entire lifetime.
  let selectedAssetRef = $state(untrack(() => assetRef));
  let activeGroupJobId = $state<string | null>(untrack(() => jobIdHint));
  let showDeleteConfirm = $state(false);
  let showFrameExtraction = $state(false);
  let frameExtractionTrigger = $state<HTMLButtonElement | null>(null);
  let renaming = $state(false);
  let renameValue = $state('');
  let renameIntentConsumed = $state(untrack(() => !startInRename));
  let frameExtractionIntentConsumed = $state(untrack(() => !startFrameExtraction));
  let lineageExpanded = $state(false);

  function focusOnMount(node: HTMLElement) {
    node.focus();
  }

  const queryClient = useQueryClient();
  const detailQuery = createQuery(() => libraryAssetQueryOptions(selectedAssetRef));
  const currentDetail = $derived(
    detailQuery.data?.asset_ref === selectedAssetRef ? detailQuery.data : undefined,
  );

  const groupQuery = createQuery(() =>
    activeGroupJobId
      ? libraryGroupQueryOptions(activeGroupJobId)
      : {
          queryKey: ['library', 'group', 'disabled'] as const,
          queryFn: async (): Promise<LibraryGroupDetail> => {
            throw new Error('Group query is disabled');
          },
          enabled: false,
        },
  );
  const currentGroup = $derived(
    groupQuery.data && groupQuery.data.job_id === activeGroupJobId ? groupQuery.data : undefined,
  );
  const selectedOutput = $derived(
    currentGroup?.outputs.find((output) => output.asset_ref === selectedAssetRef),
  );
  const stageMedia = $derived(selectedOutput?.media ?? currentDetail?.media);
  const deleteMutation = createMutation(() => deleteAssetMutationOptions(queryClient));
  const favoriteMutation = createMutation(() => favoriteMutationOptions(queryClient));
  const renameMutation = createMutation(() => renameMutationOptions(queryClient));
  const projectMutation = createMutation(() => projectAssignmentMutationOptions(queryClient));
  const projectsQuery = createQuery(() => projectsListQueryOptions());
  // Cache-shared with the create page's ['providers'] query. Keep the whole action row in a
  // fixed-height placeholder until it resolves so navigation actions never pop into the row.
  const providersQuery = createQuery(() => providersQueryOptions());
  const availableModes = $derived(enabledModes(providersQuery.data));
  const availableRoles = $derived(enabledRoles(providersQuery.data));
  const canUseReference = $derived(
    canUseLibraryReference(providersQuery.data, currentDetail?.media.media_type),
  );
  const providersReady = $derived(providersQuery.data !== undefined || !providersQuery.isLoading);

  const actionDeps = createLibraryActionDeps(() => providersQuery.data, queryClient);

  const controller = createActionController();

  /** Fires on `onpointerdown` — before `click` and before the activation window opens — so the
   *  common path hits a warm cache and never shows the save spinner at all. */
  function startPrewarm(media: components['schemas']['MediaObject']) {
    prewarmMedia(media);
  }

  function saveActionKey(assetRef: string, capability: SaveCapability): string {
    return `${assetRef}:${capability}`;
  }

  function resetAssetUi() {
    renaming = false;
    renameValue = '';
    lineageExpanded = false;
    showDeleteConfirm = false;
    showFrameExtraction = false;
    frameExtractionTrigger = null;
  }

  // Once a selected detail is known, it—not the initial hint—defines whether a sibling group
  // applies. This also lets lineage navigation leave the old group immediately.
  $effect(() => {
    if (!currentDetail) return;
    activeGroupJobId =
      currentDetail.source === 'output' &&
      currentDetail.output_count != null &&
      currentDetail.output_count > 1
        ? (currentDetail.job_id ?? null)
        : null;
  });

  // Keyed on the URL string, not `stageMedia` identity (see fix-review D3): an unrelated
  // rerender that supplies a structurally-identical media object must not abort and restart an
  // already-running warm. `stageMediaUrl` is the sole tracked dependency.
  const stageMediaUrl = $derived(stageMedia?.original.url ?? null);

  // Viewer video prewarm is intentionally independent of fullscreen: a preview-stage open is
  // already clear playback intent. The keyed page remount and this effect teardown cancel it
  // before a neighbor begins warming.
  $effect(() => {
    const url = stageMediaUrl;
    const media = untrack(() => stageMedia);
    if (!url || !media || media.media_type !== 'video') return;

    const controller = new AbortController();
    void prewarmMediaWithSignal(media, {
      signal: controller.signal,
      ttlMs: 5 * 60_000,
    }).catch(() => undefined);

    return () => controller.abort();
  });

  // Selection is stable by asset_ref. A refetch only changes it if the selected output no
  // longer exists, in which case the first surviving output is the safe fallback.
  $effect(() => {
    if (
      !currentGroup ||
      currentGroup.outputs.length === 0 ||
      currentDetail?.job_id !== activeGroupJobId
    )
      return;
    if (!currentGroup.outputs.some((output) => output.asset_ref === selectedAssetRef)) {
      selectedAssetRef = currentGroup.outputs[0].asset_ref;
      resetAssetUi();
    }
  });

  $effect(() => {
    if (
      startFrameExtraction &&
      !frameExtractionIntentConsumed &&
      selectedAssetRef === assetRef &&
      currentDetail
    ) {
      frameExtractionIntentConsumed = true;
      if (currentDetail.media.media_type === 'video') {
        showFrameExtraction = true;
      }
    }
  });

  const isExpiringSoon = $derived.by(() => {
    if (!currentDetail || currentDetail.held) return false;
    const remaining = new Date(currentDetail.expires_at).getTime() - Date.now();
    return remaining > 0 && remaining < EXPIRES_SOON_MS;
  });

  function startRename() {
    if (!currentDetail) return;
    renameValue = assetLabel(currentDetail, '');
    renaming = true;
  }

  $effect(() => {
    if (startInRename && !renameIntentConsumed && selectedAssetRef === assetRef && currentDetail) {
      renameIntentConsumed = true;
      startRename();
    }
  });

  async function submitRename() {
    try {
      await renameMutation.mutateAsync({
        assetRef: selectedAssetRef,
        displayTitle: renameValue.trim() || null,
      });
    } catch {
      addToast({ type: 'error', message: m.error_generic() });
    } finally {
      renaming = false;
    }
  }

  async function handleDelete() {
    const deletingAssetRef = selectedAssetRef;
    try {
      const group = currentGroup;
      const index =
        group?.outputs.findIndex((output) => output.asset_ref === deletingAssetRef) ?? -1;
      const nextAssetRef =
        group && index >= 0
          ? (group.outputs[index + 1]?.asset_ref ?? group.outputs[index - 1]?.asset_ref ?? null)
          : null;

      await deleteMutation.mutateAsync(deletingAssetRef);
      addToast({ type: 'success', message: m.library_delete_success() });
      if (!group || group.outputs.length <= 1 || !nextAssetRef) {
        onclose();
      } else {
        queryClient.setQueryData<LibraryGroupDetail>(libraryKeys.group(group.job_id), (cached) =>
          cached
            ? {
                ...cached,
                outputs: cached.outputs.filter((output) => output.asset_ref !== deletingAssetRef),
              }
            : cached,
        );
        selectedAssetRef = nextAssetRef;
        resetAssetUi();
        queryClient.removeQueries({ queryKey: libraryKeys.asset(deletingAssetRef), exact: true });
      }
    } catch (error) {
      if (error instanceof ApiRequestError && error.error === 'asset_held') {
        void queryClient.invalidateQueries({
          queryKey: libraryKeys.asset(deletingAssetRef),
          exact: true,
        });
      }
      addToast({ type: 'error', message: assetDeleteError(error) });
    } finally {
      showDeleteConfirm = false;
    }
  }

  function toggleFavorite() {
    if (!currentDetail) return;
    favoriteMutation.mutate({ assetRef: selectedAssetRef, favorite: !currentDetail.is_favorite });
  }

  async function changeProject(projectId: string | null) {
    try {
      await projectMutation.mutateAsync({ assetRef: selectedAssetRef, projectId });
    } catch {
      addToast({ type: 'error', message: m.library_project_assign_error() });
    }
  }

  function navigateLineage(nextAssetRef: string) {
    if (nextAssetRef === selectedAssetRef) return;
    activeGroupJobId = null;
    selectedAssetRef = nextAssetRef;
    resetAssetUi();
  }

  function selectVariation(output: LibraryOutputItem) {
    if (output.asset_ref === selectedAssetRef) return;
    selectedAssetRef = output.asset_ref;
    resetAssetUi();
  }

  const menuItems = $derived(
    currentDetail
      ? filterVisibleLibraryActions(currentDetail.available_actions, {
          availableModes,
          availableRoles,
          canUseReference,
          generationType: currentDetail.generation_type,
        })
          .filter(
            (action) =>
              action !== 'delete' &&
              action !== 'favorite' &&
              action !== 'rename' &&
              action !== 'download' &&
              action !== 'share',
          )
          .map((action) => {
            const handler = resolveLibraryAction(
              action,
              currentDetail,
              { onExtractFrame: () => (showFrameExtraction = true) },
              actionDeps,
            );
            if (!handler) return null;
            return {
              action,
              label: libraryActionLabel(action),
              onclick: () => controller.run(action, 'navigate', handler),
            };
          })
          .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
      : [],
  );

  function handleKeydown(e: KeyboardEvent) {
    // A native modal dialog remains on the keydown path to window, so it owns these shortcuts.
    if (showFrameExtraction || feedbackDialog.isOpen) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      if (fullscreen) {
        onfullscreenchange(false);
      } else {
        onclose();
      }
      return;
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (renaming) return;
    const target = e.target;
    // Deliberate, not incidental (see fix-video-stage-review.md D5): a focused
    // input[type=range] — notably the VideoStage scrub bar — keeps its native arrow-key
    // semantics rather than being hijacked for prev/next, since overriding a focused form
    // control's own keyboard contract breaks standard a11y expectations. This is safe from a
    // keyboard-trap standpoint because Escape is evaluated above, before this exemption, so
    // focus landing in the range never blocks the user from leaving via Escape.
    if (target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
      return;
    }
    if (e.key === 'ArrowLeft') {
      if (hasPrev) onnavigate?.('prev');
    } else if (hasNext) {
      onnavigate?.('next');
    }
  }

  function handleBackdropClick(event: MouseEvent) {
    if (showFrameExtraction) return;
    if (event.target === event.currentTarget) onclose();
  }

  onMount(() => {
    document.body.style.overflow = 'hidden';
  });

  onDestroy(() => {
    document.body.style.overflow = '';
  });
</script>

<svelte:window onkeydown={handleKeydown} />

{#snippet variationsStrip()}
  {#if currentGroup && currentGroup.outputs.length > 1}
    <section aria-label={m.library_all_outputs()} class="p-5 pb-0">
      <p class="mb-2 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
        {m.library_all_outputs()}
      </p>
      <div class="grid grid-cols-4 gap-1.5 md:grid-cols-3">
        {#each currentGroup.outputs as output, index (output.asset_ref)}
          <button
            type="button"
            onclick={() => selectVariation(output)}
            aria-label={m.library_variation_label({
              index: index + 1,
              count: currentGroup.outputs.length,
            })}
            aria-pressed={selectedAssetRef === output.asset_ref}
            class="relative aspect-square overflow-hidden rounded-lg ring-offset-2 ring-offset-bg transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent {selectedAssetRef ===
            output.asset_ref
              ? 'ring-2 ring-accent'
              : ''}"
          >
            {#if output.media.media_type === 'video'}
              {@const poster = posterSrc(output.media)}
              {#if poster}
                <img
                  src={poster}
                  alt={m.library_variation_label({
                    index: index + 1,
                    count: currentGroup.outputs.length,
                  })}
                  loading="lazy"
                  decoding="async"
                  class="h-full w-full object-cover"
                />
              {:else}
                <span
                  class="flex h-full w-full flex-col items-center justify-center gap-1 bg-surface text-text-muted"
                >
                  <Video size={18} aria-hidden="true" />
                  <span class="sr-only"
                    >{m.library_variation_label({
                      index: index + 1,
                      count: currentGroup.outputs.length,
                    })}</span
                  >
                </span>
              {/if}
            {:else}
              <MediaImage
                media={output.media}
                alt={m.library_variation_label({
                  index: index + 1,
                  count: currentGroup.outputs.length,
                })}
                sizes="80px"
                class="h-full w-full object-cover"
              />
            {/if}
          </button>
        {/each}
      </div>
    </section>
  {:else if groupQuery.isError && activeGroupJobId}
    <p class="px-5 pt-5 text-xs text-text-dim">{m.error_generic()}</p>
  {/if}
{/snippet}

{#snippet detailsPanel()}
  {#if !currentDetail && detailQuery.isLoading}
    <div class="flex flex-col gap-3 p-5">
      <div class="h-4 w-2/3 animate-pulse rounded bg-surface-hover"></div>
      <div class="h-4 w-1/2 animate-pulse rounded bg-surface-hover"></div>
    </div>
  {:else if detailQuery.isError}
    <p class="p-4 text-sm text-danger">{m.error_generic()}</p>
  {:else if currentDetail}
    {@const detail = currentDetail}
    {@const saveActions = detail.available_actions.includes('download')
      ? resolveSaveCapabilities()
      : []}
    <div
      class="flex flex-col gap-4 p-5 {currentGroup && currentGroup.outputs.length > 1
        ? 'pt-4'
        : ''}"
    >
      <!-- Title / rename -->
      {#if renaming}
        <form
          class="flex items-center gap-2"
          onsubmit={(e) => {
            e.preventDefault();
            submitRename();
          }}
        >
          <input
            bind:value={renameValue}
            use:focusOnMount
            class="min-w-0 flex-1 rounded-lg border border-border bg-bg px-2 py-1 text-sm text-text"
          />
          <button type="submit" class="text-accent" aria-label={m.common_save()}>
            <Check size={16} />
          </button>
        </form>
      {:else}
        <div class="flex items-center justify-between gap-2">
          <p class="truncate text-sm font-semibold text-text">
            {assetLabel(detail, m.library_untitled())}
          </p>
          {#if detail.available_actions.includes('rename')}
            <button
              onclick={startRename}
              class="shrink-0 text-text-muted hover:text-text"
              aria-label={m.library_action_rename()}
            >
              <Pencil size={14} />
            </button>
          {/if}
        </div>
      {/if}

      {#if detail.held}
        <div
          data-testid="library-held-badge"
          class="flex w-fit items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-xs text-text-muted"
        >
          <Pin size={13} aria-hidden="true" />
          {m.library_held_badge()}
        </div>
        {#if detail.media.media_type === 'image' && isCapabilityAvailable($studioCapability)}
          {#key detail.asset_ref}
            <CastHoldersList assetRef={detail.asset_ref} />
          {/key}
        {/if}
      {/if}

      <!-- Action buttons -->
      {#if providersReady}
        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            onclick={() =>
              openFeedbackDialog({
                assetRef: selectedAssetRef,
                ...(detail.job_id ? { jobId: detail.job_id } : {}),
                initialCategory: 'generation',
              })}
            class="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-text-muted transition-colors hover:bg-surface-hover hover:text-text"
          >
            <MessageSquareWarning size={14} aria-hidden="true" />
            {m.feedback_report_problem()}
          </button>
          {#if detail.available_actions.includes('favorite')}
            <button
              onclick={toggleFavorite}
              disabled={favoriteMutation.isPending}
              class="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent/15 px-3 py-2 text-xs font-semibold text-accent transition-colors hover:bg-accent/25 disabled:opacity-50"
            >
              {detail.is_favorite ? m.library_action_unfavorite() : m.library_action_favorite()}
            </button>
          {/if}
          {#each menuItems as entry (entry.label)}
            <button
              onclick={(e) => {
                if (entry.action === 'extract_frame') {
                  frameExtractionTrigger = e.currentTarget as HTMLButtonElement;
                }
                void entry.onclick();
              }}
              disabled={controller.isGroupPending('navigate')}
              aria-busy={controller.isPending(entry.action)}
              class="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent/15 px-3 py-2 text-xs font-semibold text-accent transition-colors hover:bg-accent/25 disabled:opacity-50"
            >
              {#if controller.isPending(entry.action)}
                <Spinner size="xs" />
              {/if}
              {entry.label}
            </button>
          {/each}
          {#each saveActions as capability (capability)}
            {@const actionKey = saveActionKey(detail.asset_ref, capability)}
            <button
              onclick={() => {
                const handler = resolveLibraryAction(capability, detail, {}, actionDeps);
                if (handler) void controller.run(actionKey, 'save', handler);
              }}
              onpointerdown={capability === 'share' ? () => startPrewarm(detail.media) : undefined}
              disabled={controller.isPending(actionKey)}
              aria-busy={controller.isPending(actionKey)}
              class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border text-text transition-colors hover:bg-surface-hover disabled:opacity-50"
              aria-label={controller.isPending(actionKey)
                ? m.library_share_preparing()
                : libraryActionLabel(capability)}
              title={controller.isPending(actionKey)
                ? m.library_share_preparing()
                : libraryActionLabel(capability)}
            >
              {#if controller.isPending(actionKey)}
                <Spinner size="xs" label={m.library_share_preparing()} />
              {:else if capability === 'share'}
                <Share size={13} />
              {:else}
                <Download size={13} />
              {/if}
            </button>
          {/each}
          {#if detail.available_actions.includes('delete')}
            <button
              onclick={() => (showDeleteConfirm = true)}
              class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-danger/30 text-danger transition-colors hover:bg-danger/10"
              aria-label={m.common_delete()}
            >
              <X size={13} />
            </button>
          {/if}
        </div>
      {:else}
        <div class="h-9" aria-hidden="true"></div>
      {/if}

      <!-- Project supports the PATCH tri-state: a concrete project, loading/unknown, or null. -->
      <div class="flex items-center justify-between gap-3 border-y border-border py-3">
        <label for="asset-project" class="text-xs text-text-dim">{m.library_project()}</label>
        <select
          id="asset-project"
          value={detail.project_id ?? ''}
          disabled={projectsQuery.isLoading || projectMutation.isPending}
          onchange={(event) =>
            changeProject((event.currentTarget as HTMLSelectElement).value || null)}
          class="min-w-0 max-w-44 rounded-lg border border-border bg-bg px-2 py-1.5 text-xs font-medium text-text disabled:opacity-50"
        >
          <option value="">{m.library_project_unassigned()}</option>
          {#each projectsQuery.data?.items ?? [] as project (project.id)}
            <option value={project.id}>{project.name}</option>
          {/each}
        </select>
      </div>

      <!-- Metadata -->
      <div class="flex flex-col gap-1.5 text-xs">
        <div class="flex justify-between">
          <span class="text-text-dim">{m.library_meta_created()}</span>
          <span class="font-medium text-text">{timeAgo(detail.created_at)}</span>
        </div>
        <div class="flex justify-between">
          <span class="text-text-dim">{m.library_meta_expires()}</span>
          {#if detail.held}
            <span class="font-medium text-text">{m.library_held_no_expiry()}</span>
          {:else}
            <span class="font-medium {isExpiringSoon ? 'text-warning' : 'text-text'}"
              >{timeUntil(detail.expires_at)}</span
            >
          {/if}
        </div>
        {#if detail.media.original.width && detail.media.original.height}
          <div class="flex justify-between">
            <span class="text-text-dim">{m.library_meta_dimensions()}</span>
            <span class="font-medium text-text"
              >{detail.media.original.width} × {detail.media.original.height}</span
            >
          </div>
        {/if}

        {#if detail.source === 'upload'}
          {@const filename = assetFilename(detail)}
          {#if filename}
            <div class="flex justify-between gap-3">
              <span class="shrink-0 text-text-dim">{m.library_meta_filename()}</span>
              <span class="truncate text-right font-medium text-text">{filename}</span>
            </div>
          {/if}
        {:else}
          {#if detail.model}
            <div class="flex justify-between">
              <span class="text-text-dim">{m.library_meta_model()}</span>
              <span class="font-medium text-text">{detail.model}</span>
            </div>
          {/if}
          {#if detail.provider}
            <div class="flex justify-between">
              <span class="text-text-dim">{m.library_meta_provider()}</span>
              <span class="font-medium text-text"
                >{detail.provider.charAt(0).toUpperCase() + detail.provider.slice(1)}</span
              >
            </div>
          {/if}
          {#if detail.aspect_ratio}
            <div class="flex justify-between">
              <span class="text-text-dim">{m.library_meta_aspect_ratio()}</span>
              <span class="font-medium text-text">{formatAspectRatio(detail.aspect_ratio)}</span>
            </div>
          {/if}
          {#if detail.token_cost != null}
            <div class="flex justify-between">
              <span class="text-text-dim">{m.library_meta_cost()}</span>
              <span class="font-medium text-text">◈ {detail.token_cost}</span>
            </div>
          {/if}
        {/if}
      </div>

      <TagChipEditor assetRef={selectedAssetRef} tags={detail.tags} />

      {#if detail.prompt}
        <div>
          <p class="mb-1 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
            {m.library_meta_prompt()}
          </p>
          <p class="text-xs leading-relaxed text-text">{detail.prompt}</p>
        </div>
      {/if}

      {#if detail.negative_prompt}
        <div>
          <p class="mb-1 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
            {m.library_meta_negative_prompt()}
          </p>
          <p class="text-xs leading-relaxed text-text-dim">{detail.negative_prompt}</p>
        </div>
      {/if}

      {#if detail.lineage || detail.descendants.job_count > 0 || detail.descendants.frame_count > 0}
        <section class="border-t border-border pt-3">
          <button
            type="button"
            class="flex w-full items-center justify-between text-left"
            onclick={() => (lineageExpanded = !lineageExpanded)}
            aria-expanded={lineageExpanded}
          >
            <span class="text-[11px] font-semibold uppercase tracking-wide text-text-muted">
              {m.library_meta_lineage()}
            </span>
            {#if lineageExpanded}<ChevronDown size={14} />{:else}<ChevronRight size={14} />{/if}
          </button>
          <p class="mt-1 text-xs text-text-dim">
            {#if detail.lineage?.source_timestamp_ms != null}
              {m.library_lineage_frame_from_video()}
            {:else if detail.lineage && detail.source === 'output'}
              {m.library_lineage_generated()}
            {:else if detail.lineage}
              {m.library_lineage_extracted()}
            {:else}
              {m.library_lineage_descendants({
                jobs: detail.descendants.job_count,
                frames: detail.descendants.frame_count,
              })}
            {/if}
          </p>
          {#if lineageExpanded}
            <LineagePanel assetRef={selectedAssetRef} onNavigate={navigateLineage} />
          {/if}
        </section>
      {/if}
    </div>
  {/if}
{/snippet}

<!-- Backdrop -->
<div
  class="fixed inset-0 z-[150] flex flex-col bg-black/50 backdrop-blur-sm md:items-center md:justify-center md:bg-black/80 md:p-4"
  onclick={handleBackdropClick}
  inert={showFrameExtraction ? true : undefined}
  aria-hidden={showFrameExtraction ? 'true' : undefined}
  role="dialog"
  tabindex="-1"
  aria-modal="true"
  aria-label={m.library_details_title()}
>
  <div
    class="flex h-full w-full flex-1 flex-col overflow-hidden md:mx-auto md:h-auto md:max-h-[95dvh] md:flex-none md:w-full md:max-w-4xl md:flex-row md:rounded-2xl md:bg-bg"
  >
    <!-- Media area -->
    <div
      class="relative flex shrink-0 items-center justify-center bg-black pb-3 md:min-h-[40vh] md:flex-1 md:shrink md:pb-0"
      use:swipeNavigation={{
        onprev: () => onnavigate?.('prev'),
        onnext: () => onnavigate?.('next'),
        enabled: !!onnavigate,
      }}
    >
      <button
        onclick={onclose}
        class="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur-sm transition-colors hover:bg-white/20 md:top-4"
        aria-label={m.common_close()}
      >
        <X size={18} />
      </button>

      {#if hasPrev}
        <button
          onclick={() => onnavigate?.('prev')}
          class="absolute left-2 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur-sm transition-colors hover:bg-white/20"
          aria-label={m.library_nav_prev()}
        >
          <ChevronLeft size={20} />
        </button>
      {/if}
      {#if hasNext}
        <button
          onclick={() => onnavigate?.('next')}
          class="absolute right-2 top-1/2 z-10 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur-sm transition-colors hover:bg-white/20"
          aria-label={m.library_nav_next()}
        >
          <ChevronRight size={20} />
        </button>
      {/if}

      {#if stageMedia}
        {#if stageMedia.media_type === 'video'}
          <VideoStage
            media={stageMedia}
            {muted}
            {onmutedchange}
            active={!fullscreen}
            reserveTrailingSpace
            class="max-h-[60vh] w-full md:max-h-full"
          />
        {:else if stageMedia.media_type === 'audio'}
          <div class="w-full max-w-2xl rounded-xl border border-border bg-surface p-4">
            <AudioPlayer
              media={stageMedia}
              variant="full"
              label={currentDetail?.display_title ?? undefined}
            />
          </div>
        {:else}
          <ProgressiveImage
            media={stageMedia}
            alt={currentDetail?.display_title ?? ''}
            sizes="(max-width: 768px) 100vw, 66vw"
            loading="eager"
            class="max-h-[60vh] w-full object-contain md:max-h-full"
          />
        {/if}
        {#if stageMedia.media_type !== 'audio'}
          <button
            onclick={() => onfullscreenchange(true)}
            class="absolute bottom-3 right-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur-sm transition-colors hover:bg-white/20"
            aria-label={m.library_fullscreen_open()}
          >
            <Maximize2 size={16} />
          </button>
        {/if}
      {:else if detailQuery.isLoading || groupQuery.isLoading}
        <Spinner size="3xl" label={m.common_loading()} />
      {:else if detailQuery.isError}
        <p class="text-sm text-danger">{m.error_generic()}</p>
      {/if}
    </div>

    <!-- Panel -->
    {#if $isDesktop}
      <div class="flex w-72 shrink-0 flex-col overflow-y-auto">
        {@render variationsStrip()}
        {@render detailsPanel()}
      </div>
    {:else}
      <div class="shrink-0 bg-bg">
        {@render variationsStrip()}
      </div>
      <div class="safe-bottom-padding min-h-0 flex-1 overflow-y-auto overscroll-contain bg-bg">
        {@render detailsPanel()}
      </div>
    {/if}
  </div>
</div>

{#if fullscreen && stageMedia}
  <div
    class="fixed inset-0 z-[250] flex items-center justify-center bg-black"
    use:swipeNavigation={{
      onprev: () => onnavigate?.('prev'),
      onnext: () => onnavigate?.('next'),
      enabled: !!onnavigate,
    }}
  >
    <button
      onclick={() => onfullscreenchange(false)}
      class="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur-sm transition-colors hover:bg-white/20"
      aria-label={m.library_fullscreen_close()}
    >
      <Minimize2 size={18} />
    </button>

    {#if stageMedia.media_type === 'video'}
      <VideoStage
        media={stageMedia}
        {muted}
        {onmutedchange}
        active={true}
        reserveTrailingSpace={false}
        class="h-full w-full"
      />
    {:else if stageMedia.media_type === 'audio'}
      <AudioPlayer
        media={stageMedia}
        variant="full"
        label={currentDetail?.display_title ?? undefined}
        class="h-full w-full max-w-2xl p-5"
      />
    {:else}
      <ProgressiveImage
        media={stageMedia}
        alt={currentDetail?.display_title ?? ''}
        sizes="100vw"
        loading="eager"
        class="h-full w-full object-contain"
      />
    {/if}
  </div>
{/if}

{#if showDeleteConfirm}
  <ConfirmDeleteModal
    title={m.library_delete_title()}
    message={m.library_delete_confirm_text()}
    isPending={deleteMutation.isPending}
    onconfirm={handleDelete}
    oncancel={() => (showDeleteConfirm = false)}
  />
{/if}

{#if showFrameExtraction && currentDetail}
  {@const parsedRef = parseAssetRef(selectedAssetRef)}
  <FrameExtractModal
    assetRef={`${parsedRef.source}:${parsedRef.id}`}
    media={stageMedia ?? currentDetail.media}
    trigger={frameExtractionTrigger}
    onclose={() => (showFrameExtraction = false)}
  />
{/if}
