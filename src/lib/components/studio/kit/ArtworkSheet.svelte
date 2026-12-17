<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte';
  import {
    createInfiniteQuery,
    createMutation,
    createQuery,
    useQueryClient,
  } from '@tanstack/svelte-query';
  import type { components } from '$lib/api/types';
  import Sheet from '$lib/components/shared/Sheet.svelte';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import InfiniteScrollSentinel from '$lib/components/shared/InfiniteScrollSentinel.svelte';
  import {
    invalidateAfterUpload,
    libraryAssetQueryOptions,
    libraryListInfiniteQueryOptions,
  } from '$lib/queries/library';
  import {
    importSunoCoverMutationOptions,
    setProjectArtworkMutationOptions,
    setTrackArtworkMutationOptions,
  } from '$lib/queries/studioReleaseKit';
  import { trackAudioInfiniteQueryOptions } from '$lib/queries/studioTrackAudio';
  import { sunoConnectionQueryOptions, sunoState } from '$lib/queries/sunoLink';
  import { artworkFit, type ArtworkFit, type ArtworkOwner } from '$lib/studio/artwork';
  import { createArtworkFlow } from '$lib/studio/artworkFlow.svelte';
  import { artworkError } from '$lib/studio/formErrors';
  import { sunoCoverAudios, sunoCoverError } from '$lib/studio/sunoCover';
  import {
    decodeImage,
    encodeArtwork,
    artworkFilename,
    ArtworkEncodingError,
    ArtworkTooLargeError,
  } from '$lib/studio/artworkEncode';
  import { initialCrop, isFullSquare, toSourceRect, type SquareCrop } from '$lib/studio/cropMath';
  import { fetchOriginalBlob } from '$lib/media/save/fetchOriginal';
  import { getOrFetchBlob } from '$lib/media/save/blobCache';
  import { protectedOriginalCacheKey } from '$lib/media/save/cacheKey';
  import { uploadMedia } from '$lib/api/upload';
  import { ACCEPTED_IMAGE_TYPES, MAX_UPLOAD_BYTES_BY_KIND } from '$lib/utils/constants';
  import { guardUnsavedChanges, type ResumeNavigation } from '$lib/utils/unsavedChangesGuard';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { createArtworkSelection, type SelectionToken } from '$lib/studio/artworkSelection';
  import { setAppDirty } from '$lib/services/appDirty';
  import { studioTrack } from '$lib/studio/paths';
  import { addToast } from '$lib/stores/toasts';
  import SquareCropper from './SquareCropper.svelte';
  import LibraryImageGrid from './LibraryImageGrid.svelte';
  import SunoCoverPanel from './SunoCoverPanel.svelte';
  import * as m from '$paraglide/messages';

  type LibraryAssetItem = components['schemas']['LibraryAssetItem'];
  type TrackAudio = components['schemas']['TrackAudioOut'];
  type MediaObject = components['schemas']['MediaObject'];
  type Tab = 'library' | 'device' | 'suno';
  type LibrarySourceTab = 'uploads' | 'generated';

  let { owner, title, onclose }: { owner: ArtworkOwner; title: string; onclose: () => void } =
    $props();
  const qc = useQueryClient();
  const session = componentSession();
  const imageSelection = createArtworkSelection(session);
  function closeSheet(): void {
    onclose();
  }
  const trackSet = createMutation(() => setTrackArtworkMutationOptions(qc, owner.projectId));
  const projectSet = createMutation(() => setProjectArtworkMutationOptions(qc, owner.projectId));
  const coverImport = createMutation(() => importSunoCoverMutationOptions(qc, owner.projectId));
  const sunoConnectionQuery = createQuery(() => ({
    ...sunoConnectionQueryOptions(),
    enabled: owner.kind === 'track',
  }));
  const audioQuery = createInfiniteQuery(() => ({
    ...trackAudioInfiniteQueryOptions(owner.kind === 'track' ? owner.trackId : ''),
    enabled: owner.kind === 'track',
  }));
  const connection = $derived(sunoState(sunoConnectionQuery));
  const panelConnection = $derived(
    connection === 'active' || connection === 'not_connected' || connection === 'reauth'
      ? connection
      : null,
  );
  const sunoAudios = $derived(
    sunoCoverAudios(audioQuery.data?.pages.flatMap((page) => page.items) ?? []),
  );
  const showSunoTab = $derived(
    owner.kind === 'track' && panelConnection !== null && sunoAudios.length > 0,
  );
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
      importSunoCover: (target, audioId) =>
        coverImport.mutateAsync({ trackId: target.trackId, audioId }),
    },
    onDone: closeSheet,
    onLateDone: () => addToast({ type: 'success', message: m.studio_artwork_saved_toast() }),
    onLateError: (error, attemptOwner, origin) => {
      const message =
        origin === 'suno'
          ? sunoCoverLateMessage(error, attemptOwner)
          : artworkError(error, attemptOwner).message;
      if (message) addToast({ type: 'error', message });
    },
  });
  let tab = $state<Tab>('library');
  let heading: HTMLHeadingElement | undefined = $state();
  let librarySource = $state<LibrarySourceTab>('uploads');
  let libraryQuery = createInfiniteQuery(() => ({
    ...libraryListInfiniteQueryOptions({
      source: librarySource === 'uploads' ? 'upload' : 'output',
      media_type: 'image',
    }),
    enabled: tab === 'library',
  }));
  let items = $derived(libraryQuery.data?.pages.flatMap((page) => page.items) ?? []);
  let selection = $state<{
    bitmap: import('$lib/studio/artworkEncode').ArtworkBitmap;
    file: File | null;
    fit: ArtworkFit | null;
  } | null>(null);
  let activeSelectionToken: SelectionToken | null = null;
  let bitmap = $derived(selection?.bitmap ?? null);
  let crop = $state<SquareCrop | null>(null);
  let loadingImage = $state(false);
  let preparationError = $state('');
  let cropNotice = $state('');
  let discardOpen = $state(false);
  let pendingLeave: ResumeNavigation | null = null;
  let dirty = $derived(selection !== null || loadingImage || flow.busy);
  let busy = $derived(flow.busy);

  $effect(() => {
    if (
      tab === 'suno' &&
      !showSunoTab &&
      !flow.busy &&
      flow.state.step !== 'crop' &&
      selection === null
    )
      switchTab('library');
  });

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
    imageSelection.cancel();
    selection?.bitmap.close();
  });

  function requestClose(): void {
    if (busy) return;
    if (dirty) discardOpen = true;
    else onclose();
  }

  function confirmDiscard(): void {
    discardOpen = false;
    cancelImageSelection();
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

  function releaseSelectedBitmap(): void {
    const current = selection;
    selection = null;
    current?.bitmap.close();
  }

  function cancelImageSelection(): void {
    imageSelection.cancel();
    activeSelectionToken = null;
    loadingImage = false;
    crop = null;
    cropNotice = '';
    releaseSelectedBitmap();
  }

  function beginImageSelection(): SelectionToken {
    const token = imageSelection.begin();
    releaseSelectedBitmap();
    crop = null;
    preparationError = '';
    loadingImage = true;
    activeSelectionToken = token;
    return token;
  }

  function switchTab(next: Tab): void {
    if (next === tab || flow.busy) return;
    cancelImageSelection();
    flow.backToPick();
    preparationError = '';
    tab = next;
  }

  async function openCrop(
    resolveMedia: (signal: AbortSignal) => Promise<MediaObject>,
    options: { importedCover?: boolean; notice?: string; onFailure?: () => string } = {},
  ): Promise<void> {
    const token = beginImageSelection();
    try {
      if (!token.current) return;
      const media = await resolveMedia(token.signal);
      if (!token.current) return;
      if (options.importedCover) {
        const fit = artworkFit({
          width: media.original.width,
          height: media.original.height,
          content_type: media.original.content_type,
        });
        if (fit === 'too_small' || fit === 'unknown') {
          flow.backToPick();
          preparationError = `${fitMessage(fit)} ${m.studio_artwork_saved_to_library()}`;
          return;
        }
      }
      const key = protectedOriginalCacheKey(media);
      if (!key) throw new Error('missing_original');
      const blob = await getOrFetchBlob(
        key,
        (signal) => fetchOriginalBlob(media, signal),
        () => Date.now(),
        { signal: token.signal },
      );
      if (!token.current) return;
      const decoded = await decodeImage(blob);
      if (!token.current) {
        decoded.close();
        return;
      }
      selection = { bitmap: decoded, file: null, fit: null };
      crop = initialCrop(decoded.width, decoded.height);
      flow.showCrop();
      cropNotice = options.notice ?? '';
      await tick();
      heading?.focus();
    } catch (error) {
      if (!token.current) return;
      preparationError = options.onFailure
        ? options.onFailure()
        : error instanceof ArtworkEncodingError && error.reason === 'canvas_too_large'
          ? m.studio_artwork_canvas_too_large()
          : error instanceof ArtworkEncodingError && error.reason === 'decode_failed'
            ? m.studio_artwork_decode_failed()
            : m.studio_artwork_save_error();
    } finally {
      if (token.current) loadingImage = false;
    }
  }

  async function openSunoRefusalCrop(assetRef: string, notice: string): Promise<void> {
    await openCrop(async () => (await qc.fetchQuery(libraryAssetQueryOptions(assetRef))).media, {
      importedCover: true,
      notice,
      onFailure: () => {
        flow.backToPick();
        return m.studio_suno_cover_needs_crop_library();
      },
    });
  }

  async function useSunoCover(audio: TrackAudio): Promise<void> {
    const attempt = session.capture();
    const attemptOwner = flow.owner;
    cancelImageSelection();
    preparationError = '';
    cropNotice = '';
    try {
      await flow.importFromSuno(audio.id);
    } catch (error) {
      if (!attempt.active) return;
      const mapped = sunoCoverError(error, attemptOwner);
      if (mapped.close) return onclose();
      if (mapped.cropAsset) await openSunoRefusalCrop(mapped.cropAsset, mapped.message);
    }
  }

  async function useLibrary(item: LibraryAssetItem): Promise<void> {
    cancelImageSelection();
    preparationError = '';
    try {
      await flow.useExisting(item.asset_ref);
    } catch (error) {
      const mapped = artworkError(error, owner);
      if (mapped.close) onclose();
      else if (mapped.canCrop) {
        const fit = fitFor(item);
        if (fit === 'too_small' || fit === 'unknown') {
          flow.backToPick();
          preparationError = fitMessage(fit);
        } else {
          await openCrop(async () => item.media);
        }
      }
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
    const token = beginImageSelection();
    try {
      const decoded = await decodeImage(file);
      if (!token.current) {
        decoded.close();
        return;
      }
      const fit = artworkFit({
        width: decoded.width,
        height: decoded.height,
        content_type: typeFromFile(file),
      });
      if (fit === 'too_small' || fit === 'unknown') {
        decoded.close();
        preparationError = fitMessage(fit);
        return;
      }
      selection = { bitmap: decoded, file, fit };
      crop = initialCrop(decoded.width, decoded.height);
      flow.showCrop();
      await tick();
      heading?.focus();
    } catch (error) {
      if (!token.current) return;
      preparationError =
        error instanceof ArtworkEncodingError && error.reason === 'canvas_too_large'
          ? m.studio_artwork_canvas_too_large()
          : m.studio_artwork_decode_failed();
    } finally {
      if (token.current) loadingImage = false;
    }
  }

  async function saveCrop(): Promise<void> {
    if (!selection || !crop || !activeSelectionToken || busy) return;
    const currentSelection = selection;
    const token = activeSelectionToken;
    const currentCrop = { ...crop };
    const currentRect = toSourceRect(currentCrop);
    const deviceFile = currentSelection.file;
    const fullOriginal =
      deviceFile !== null &&
      currentSelection.fit === 'ok' &&
      deviceFile.size <= MAX_UPLOAD_BYTES_BY_KIND.image &&
      isFullSquare(currentCrop, currentSelection.bitmap.width, currentSelection.bitmap.height);
    try {
      await flow.save(async () => {
        const uploadFile = fullOriginal
          ? deviceFile
          : artworkFilename(
              await encodeArtwork(currentSelection.bitmap, currentRect),
              Math.min(currentRect.width, 3000),
            );
        if (uploadFile.size > MAX_UPLOAD_BYTES_BY_KIND.image) throw new ArtworkTooLargeError();
        return uploadFile;
      }, token);
      cropNotice = '';
    } catch (error) {
      const mapped = artworkError(error, owner);
      if (mapped.close) onclose();
    }
  }

  function mutationErrorMessage(): string {
    if (flow.state.origin === 'suno') return sunoCoverError(flow.state.error, flow.owner).message;
    if (flow.state.error instanceof ArtworkEncodingError) {
      if (flow.state.error.reason === 'canvas_too_large')
        return m.studio_artwork_canvas_too_large();
      if (flow.state.error.reason === 'decode_failed') return m.studio_artwork_decode_failed();
    }
    if (flow.state.error instanceof ArtworkTooLargeError) return m.library_upload_too_large();
    const apiMessage = artworkError(flow.state.error, owner).message;
    return flow.state.lastAttempt?.uploaded
      ? `${m.studio_artwork_saved_to_library()} ${apiMessage}`
      : apiMessage;
  }

  function sunoCoverLateMessage(error: unknown, attemptOwner: ArtworkOwner): string {
    const mapped = sunoCoverError(error, attemptOwner);
    return mapped.needsCrop ? m.studio_suno_cover_needs_crop_later() : mapped.message;
  }

  function updateZoomCrop(value: SquareCrop): void {
    if (busy) return;
    crop = value;
    flow.clearAttempt();
  }
</script>

<Sheet ariaLabel={m.studio_artwork_sheet_title()} onclose={requestClose}>
  <div class="space-y-5">
    <div class="flex items-center justify-between gap-3">
      <h2 bind:this={heading} tabindex="-1" class="font-display text-xl font-semibold">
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
        disabled={busy}
        oncrop={updateZoomCrop}
      />
      {#if cropNotice}<p role="status" class="text-sm text-text-muted">{cropNotice}</p>{/if}
      {#if preparationError}<p role="alert" class="text-sm text-danger">{preparationError}</p>{/if}
      <div class="flex flex-wrap justify-between gap-2">
        <button
          class="min-h-11 rounded-lg border border-border px-4"
          type="button"
          disabled={busy}
          onclick={() => {
            cancelImageSelection();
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
          disabled={busy}
          onclick={() => switchTab('library')}>{m.studio_artwork_library()}</button
        >
        <button
          class="min-h-11 px-3 text-sm font-semibold {tab === 'device'
            ? 'border-b-2 border-accent text-accent'
            : 'text-text-muted'}"
          type="button"
          aria-pressed={tab === 'device'}
          disabled={busy}
          onclick={() => switchTab('device')}>{m.studio_artwork_device()}</button
        >
        {#if showSunoTab}
          <button
            class="min-h-11 px-3 text-sm font-semibold {tab === 'suno'
              ? 'border-b-2 border-accent text-accent'
              : 'text-text-muted'}"
            type="button"
            aria-pressed={tab === 'suno'}
            disabled={busy}
            onclick={() => switchTab('suno')}>{m.studio_artwork_suno()}</button
          >
        {/if}
      </div>
      {#if loadingImage}<p role="status" class="text-sm text-text-muted">
          {m.studio_artwork_opening()}
        </p>{/if}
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
            type="button"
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
            oncrop={(item) => void openCrop(async () => item.media)}
          >
            {#snippet footer()}
              {#if libraryQuery.isFetchNextPageError}
                <p class="col-span-full text-sm text-danger" role="alert">
                  {m.library_load_error()}
                </p>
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
      {:else if tab === 'device'}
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
      {:else if tab === 'suno' && owner.kind === 'track' && panelConnection}
        <SunoCoverPanel
          audios={sunoAudios}
          connection={panelConnection}
          returnTo={studioTrack(owner.projectId, owner.trackId)}
          busy={flow.busy}
          importingAudioId={flow.state.importingAudioId}
          refreshError={audioQuery.isRefetchError}
          onuse={(audio) => void useSunoCover(audio)}
          onretry={() => void audioQuery.refetch().catch(() => undefined)}
        />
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
    isPending={flow.state.step === 'uploading' || flow.state.step === 'saving'}
    onconfirm={confirmDiscard}
    oncancel={() => {
      discardOpen = false;
      pendingLeave = null;
    }}
  />{/if}
