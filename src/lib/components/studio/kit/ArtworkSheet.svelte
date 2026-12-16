<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { createInfiniteQuery, createMutation, useQueryClient } from '@tanstack/svelte-query';
  import type { components } from '$lib/api/types';
  import Sheet from '$lib/components/shared/Sheet.svelte';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import InfiniteScrollSentinel from '$lib/components/shared/InfiniteScrollSentinel.svelte';
  import { libraryListInfiniteQueryOptions, invalidateAfterUpload } from '$lib/queries/library';
  import {
    setProjectArtworkMutationOptions,
    setTrackArtworkMutationOptions,
  } from '$lib/queries/studioReleaseKit';
  import { artworkFit, type ArtworkFit, type ArtworkOwner } from '$lib/studio/artwork';
  import { createArtworkFlow } from '$lib/studio/artworkFlow.svelte';
  import { artworkError } from '$lib/studio/formErrors';
  import {
    decodeImage,
    encodeArtwork,
    artworkFilename,
    ArtworkEncodingError,
  } from '$lib/studio/artworkEncode';
  import { initialCrop, isFullSquare, toSourceRect, type SquareCrop } from '$lib/studio/cropMath';
  import { fetchOriginalBlob } from '$lib/media/save/fetchOriginal';
  import { getOrFetchBlob } from '$lib/media/save/blobCache';
  import { protectedOriginalCacheKey } from '$lib/media/save/cacheKey';
  import { uploadMedia } from '$lib/api/upload';
  import { ACCEPTED_IMAGE_TYPES, MAX_UPLOAD_BYTES_BY_KIND } from '$lib/utils/constants';
  import { guardUnsavedChanges, type ResumeNavigation } from '$lib/utils/unsavedChangesGuard';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { setAppDirty } from '$lib/services/appDirty';
  import { addToast } from '$lib/stores/toasts';
  import SquareCropper from './SquareCropper.svelte';
  import LibraryImageGrid from './LibraryImageGrid.svelte';
  import * as m from '$paraglide/messages';

  type LibraryAssetItem = components['schemas']['LibraryAssetItem'];
  type Tab = 'library' | 'device';
  type LibrarySourceTab = 'uploads' | 'generated';

  let { owner, title, onclose }: { owner: ArtworkOwner; title: string; onclose: () => void } =
    $props();
  const qc = useQueryClient();
  const session = componentSession();
  function closeSheet(): void {
    onclose();
  }
  const trackSet = createMutation(() => setTrackArtworkMutationOptions(qc, owner.projectId));
  const projectSet = createMutation(() => setProjectArtworkMutationOptions(qc, owner.projectId));
  const flow = createArtworkFlow({
    owner: untrack(() => owner),
    session,
    mutations: {
      upload: async (file) => {
        const uploaded = await uploadMedia(file);
        invalidateAfterUpload(qc);
        return uploaded;
      },
      setArtwork: (target, assetRef) =>
        target.kind === 'track'
          ? trackSet.mutateAsync({ trackId: target.trackId, assetRef })
          : projectSet.mutateAsync({ assetRef }),
    },
    onDone: closeSheet,
    onLateDone: () => addToast({ type: 'success', message: m.studio_artwork_saved_toast() }),
    onLateError: (error, attemptOwner) =>
      addToast({ type: 'error', message: artworkError(error, attemptOwner).message }),
  });
  let tab = $state<Tab>('library');
  let librarySource = $state<LibrarySourceTab>('uploads');
  let libraryQuery = createInfiniteQuery(() => ({
    ...libraryListInfiniteQueryOptions({
      source: librarySource === 'uploads' ? 'upload' : 'output',
      media_type: 'image',
    }),
    enabled: tab === 'library',
  }));
  let items = $derived(libraryQuery.data?.pages.flatMap((page) => page.items) ?? []);
  let selectedDeviceFile = $state<File | null>(null);
  let bitmap = $state<import('$lib/studio/artworkEncode').ArtworkBitmap | null>(null);
  let crop = $state<SquareCrop | null>(null);
  let deviceFit = $state<ArtworkFit | null>(null);
  let preparationError = $state('');
  let discardOpen = $state(false);
  let pendingLeave: ResumeNavigation | null = null;
  let originalController: AbortController | null = null;
  let dirty = $derived(
    bitmap !== null ||
      flow.state.step === 'uploading' ||
      flow.state.step === 'saving' ||
      selectedDeviceFile !== null,
  );
  let busy = $derived(flow.state.step === 'uploading' || flow.state.step === 'saving');

  $effect(() => {
    const release = setAppDirty('artwork-sheet', dirty);
    return release;
  });
  guardUnsavedChanges({
    isDirty: () => dirty,
    onBlocked: (resume) => {
      pendingLeave = resume;
      discardOpen = true;
    },
  });

  onDestroy(() => {
    originalController?.abort();
    bitmap?.close();
  });

  function requestClose(): void {
    if (busy) return;
    if (dirty) discardOpen = true;
    else onclose();
  }

  function confirmDiscard(): void {
    discardOpen = false;
    originalController?.abort();
    if (pendingLeave) {
      const resume = pendingLeave;
      pendingLeave = null;
      resume();
      return;
    }
    onclose();
  }

  function fitFor(item: LibraryAssetItem): ArtworkFit {
    return artworkFit({
      width: item.media.original.width,
      height: item.media.original.height,
      content_type: item.media.original.content_type,
    });
  }

  function fitMessage(fit: ArtworkFit): string {
    if (fit === 'too_small') return m.studio_artwork_too_small();
    if (fit === 'unknown') return m.studio_artwork_dimensions_unknown();
    return '';
  }

  async function openLibraryCrop(item: LibraryAssetItem): Promise<void> {
    originalController?.abort();
    const controller = new AbortController();
    originalController = controller;
    const loadSession = session.capture();
    selectedDeviceFile = null;
    preparationError = '';
    bitmap?.close();
    bitmap = null;
    try {
      const key = protectedOriginalCacheKey(item.media);
      if (!key) throw new Error('missing_original');
      const blob = await getOrFetchBlob(
        key,
        (signal) => fetchOriginalBlob(item.media, signal),
        () => Date.now(),
        { signal: controller.signal },
      );
      const decoded = await decodeImage(blob);
      if (controller.signal.aborted || !loadSession.active) {
        decoded.close();
        return;
      }
      bitmap = decoded;
      crop = initialCrop(decoded.width, decoded.height);
      flow.showCrop();
    } catch (error) {
      if (controller.signal.aborted) return;
      preparationError =
        error instanceof ArtworkEncodingError && error.reason === 'canvas_too_large'
          ? m.studio_artwork_canvas_too_large()
          : error instanceof ArtworkEncodingError && error.reason === 'decode_failed'
            ? m.studio_artwork_decode_failed()
            : m.studio_artwork_save_error();
    }
  }

  async function useLibrary(item: LibraryAssetItem): Promise<void> {
    preparationError = '';
    try {
      await flow.useExisting(item.asset_ref);
    } catch (error) {
      const mapped = artworkError(error, owner);
      if (mapped.close) onclose();
      else if (mapped.canCrop) await openLibraryCrop(item);
    }
  }

  function typeFromFile(file: File): string {
    if (file.type) return file.type;
    const extension = file.name.split('.').at(-1)?.toLocaleLowerCase();
    if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg';
    if (extension === 'png') return 'image/png';
    if (extension === 'webp') return 'image/webp';
    if (extension === 'heic') return 'image/heic';
    if (extension === 'heif') return 'image/heif';
    return '';
  }

  async function chooseDeviceImage(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const decodeSession = session.capture();
    preparationError = '';
    selectedDeviceFile = file;
    bitmap?.close();
    bitmap = null;
    try {
      const decoded = await decodeImage(file);
      if (!decodeSession.active) {
        decoded.close();
        return;
      }
      const fit = artworkFit({
        width: decoded.width,
        height: decoded.height,
        content_type: typeFromFile(file),
      });
      deviceFit = fit;
      if (fit === 'too_small' || fit === 'unknown') {
        decoded.close();
        bitmap = null;
        selectedDeviceFile = null;
        preparationError = fitMessage(fit);
        return;
      }
      bitmap = decoded;
      crop = initialCrop(decoded.width, decoded.height);
      flow.showCrop();
    } catch (error) {
      if (!decodeSession.active) return;
      selectedDeviceFile = null;
      preparationError =
        error instanceof ArtworkEncodingError && error.reason === 'canvas_too_large'
          ? m.studio_artwork_canvas_too_large()
          : m.studio_artwork_decode_failed();
    }
  }

  async function saveCrop(): Promise<void> {
    if (!bitmap || !crop || busy) return;
    const currentBitmap = bitmap;
    const currentCrop = { ...crop };
    const currentRect = toSourceRect(currentCrop);
    const deviceFile = selectedDeviceFile;
    const fullOriginal =
      deviceFile !== null &&
      deviceFit === 'ok' &&
      deviceFile.size <= MAX_UPLOAD_BYTES_BY_KIND.image &&
      isFullSquare(currentCrop, currentBitmap.width, currentBitmap.height);
    let uploadFile: File;
    if (fullOriginal) {
      uploadFile = deviceFile;
    } else {
      try {
        const encoded = await encodeArtwork(currentBitmap, currentRect);
        uploadFile = artworkFilename(encoded, Math.min(currentRect.width, 3000));
      } catch (error) {
        preparationError =
          error instanceof ArtworkEncodingError && error.reason === 'canvas_too_large'
            ? m.studio_artwork_canvas_too_large()
            : m.studio_artwork_save_error();
        return;
      }
    }
    if (uploadFile.size > MAX_UPLOAD_BYTES_BY_KIND.image) {
      preparationError = m.library_upload_too_large();
      return;
    }
    try {
      await flow.save(uploadFile);
    } catch (error) {
      const mapped = artworkError(error, owner);
      if (mapped.close) onclose();
    }
  }

  function mutationErrorMessage(): string {
    if (flow.state.error instanceof ArtworkEncodingError) {
      if (flow.state.error.reason === 'canvas_too_large')
        return m.studio_artwork_canvas_too_large();
      if (flow.state.error.reason === 'decode_failed') return m.studio_artwork_decode_failed();
    }
    const apiMessage = artworkError(flow.state.error, owner).message;
    return flow.state.lastAttempt?.uploaded
      ? `${m.studio_artwork_saved_to_library()} ${apiMessage}`
      : apiMessage;
  }

  function updateZoomCrop(value: SquareCrop): void {
    crop = value;
    flow.clearAttempt();
  }
</script>

<Sheet ariaLabel={m.studio_artwork_sheet_title()} onclose={requestClose}>
  <div class="space-y-5">
    <div class="flex items-center justify-between gap-3">
      <h2 class="font-display text-xl font-semibold">
        {flow.state.step === 'crop' || flow.state.origin === 'crop'
          ? m.studio_artwork_crop_title()
          : m.studio_artwork_sheet_title()}
      </h2>
      <button
        class="min-h-11 min-w-11 rounded-lg border border-border text-xl"
        type="button"
        aria-label={m.common_close()}
        onclick={requestClose}>×</button
      >
    </div>

    {#if (flow.state.step === 'crop' || (flow.state.origin === 'crop' && (flow.state.step === 'error' || busy))) && bitmap && crop}
      <SquareCropper
        {bitmap}
        alt={owner.kind === 'track'
          ? m.studio_artwork_track_alt({ title })
          : m.studio_artwork_album_alt({ name: title })}
        {crop}
        oncrop={updateZoomCrop}
      />
      <p class="sr-only">{m.studio_artwork_pan_help()}</p>
      {#if preparationError}<p role="alert" class="text-sm text-danger">{preparationError}</p>{/if}
      <div class="flex flex-wrap justify-between gap-2">
        <button
          class="min-h-11 rounded-lg border border-border px-4"
          type="button"
          disabled={busy}
          onclick={() => {
            bitmap?.close();
            bitmap = null;
            selectedDeviceFile = null;
            flow.backToPick();
          }}>{m.common_back()}</button
        >
        {#if flow.state.step === 'error' && flow.state.error}
          <p role="alert" class="w-full text-sm text-danger">{mutationErrorMessage()}</p>
        {/if}
        <button
          class="min-h-11 rounded-lg bg-accent px-4 font-semibold text-bg disabled:opacity-50"
          type="button"
          disabled={busy}
          onclick={() =>
            flow.state.step === 'error' && flow.state.lastAttempt
              ? void flow.retry().catch(() => undefined)
              : void saveCrop()}
          >{flow.state.step === 'error' && flow.state.lastAttempt
            ? m.studio_artwork_retry()
            : m.common_save()}</button
        >
      </div>
    {:else}
      <div class="flex gap-2 border-b border-border">
        <button
          class="min-h-11 px-3 text-sm font-semibold {tab === 'library'
            ? 'border-b-2 border-accent text-accent'
            : 'text-text-muted'}"
          type="button"
          aria-pressed={tab === 'library'}
          onclick={() => (tab = 'library')}>{m.studio_artwork_library()}</button
        >
        <button
          class="min-h-11 px-3 text-sm font-semibold {tab === 'device'
            ? 'border-b-2 border-accent text-accent'
            : 'text-text-muted'}"
          type="button"
          aria-pressed={tab === 'device'}
          onclick={() => (tab = 'device')}>{m.studio_artwork_device()}</button
        >
      </div>
      {#if tab === 'library'}
        <div class="flex gap-2">
          <button
            class="min-h-11 px-3 text-sm font-semibold {librarySource === 'uploads'
              ? 'text-accent'
              : 'text-text-muted'}"
            type="button"
            aria-pressed={librarySource === 'uploads'}
            onclick={() => (librarySource = 'uploads')}>{m.studio_artwork_uploads()}</button
          >
          <button
            class="min-h-11 px-3 text-sm font-semibold {librarySource === 'generated'
              ? 'text-accent'
              : 'text-text-muted'}"
            type="button"
            aria-pressed={librarySource === 'generated'}
            onclick={() => (librarySource = 'generated')}>{m.studio_artwork_generated()}</button
          >
        </div>
        {#if libraryQuery.isLoading}
          <p role="status" class="py-8 text-center text-sm text-text-muted">{m.common_loading()}</p>
        {:else if libraryQuery.isLoadingError}
          <p role="alert" class="text-sm text-danger">{m.library_load_error()}</p>
          <button
            class="min-h-11 rounded-lg border border-border px-4"
            onclick={() => void libraryQuery.refetch().catch(() => undefined)}
            >{m.studio_retry()}</button
          >
        {:else if items.length === 0}
          <p class="py-8 text-center text-sm text-text-muted">{m.studio_artwork_empty()}</p>
        {:else}
          <LibraryImageGrid
            {items}
            {fitFor}
            {fitMessage}
            {busy}
            onuse={(item) => void useLibrary(item)}
            oncrop={(item) => void openLibraryCrop(item)}
          >
            {#snippet footer()}
              {#if libraryQuery.isFetchNextPageError}
                <p class="col-span-full text-sm text-danger" role="alert">
                  {m.library_load_error()}
                </p>
                <button
                  class="col-span-full min-h-11 rounded-lg border border-border px-4"
                  onclick={() => void libraryQuery.fetchNextPage().catch(() => undefined)}
                  >{m.studio_retry()}</button
                >
              {/if}
              <div class="col-span-full">
                <InfiniteScrollSentinel
                  onVisible={() => void libraryQuery.fetchNextPage()}
                  disabled={!libraryQuery.hasNextPage || libraryQuery.isFetchingNextPage}
                />
              </div>
            {/snippet}
          </LibraryImageGrid>
        {/if}
      {:else}
        <label
          class="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-border px-4 font-semibold"
        >
          {m.studio_artwork_choose_file()}
          <input
            class="sr-only"
            type="file"
            accept={[...ACCEPTED_IMAGE_TYPES, 'image/heic', 'image/heif', '.heic', '.heif'].join(
              ',',
            )}
            aria-label={m.studio_artwork_choose_file()}
            onchange={chooseDeviceImage}
          />
        </label>
      {/if}
      {#if preparationError}<p role="alert" class="text-sm text-danger">{preparationError}</p>{/if}
      {#if flow.state.step === 'error' && flow.state.error}
        <p role="alert" class="text-sm text-danger">{mutationErrorMessage()}</p>
        {#if flow.state.lastAttempt}
          <button
            class="min-h-11 rounded-lg border border-border px-4"
            type="button"
            disabled={busy}
            onclick={() => void flow.retry().catch(() => undefined)}
            >{m.studio_artwork_retry()}</button
          >
        {/if}
      {/if}
    {/if}
  </div>
</Sheet>

{#if discardOpen}<ConfirmDialog
    title={m.studio_artwork_discard_title()}
    message={m.studio_artwork_discard_message()}
    confirmLabel={m.studio_artwork_discard_confirm()}
    cancelLabel={m.common_cancel()}
    tone="danger"
    isPending={busy}
    onconfirm={confirmDiscard}
    oncancel={() => {
      discardOpen = false;
      pendingLeave = null;
    }}
  />{/if}
