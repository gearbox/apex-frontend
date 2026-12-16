<script lang="ts">
  import type { components } from '$lib/api/types';
  import { fetchOriginalBlob } from '$lib/media/save/fetchOriginal';
  import { getOrFetchBlob } from '$lib/media/save/blobCache';
  import { protectedOriginalCacheKey } from '$lib/media/save/cacheKey';
  import { prewarmMedia } from '$lib/media/save/prewarm';
  import { saveMedia } from '$lib/media/save/saveMedia';
  import { downloadBlob, shareFile } from '$lib/media/save/savers';
  import { resolveSaveCapabilities } from '$lib/media/save/capabilities';
  import { toastSaveError } from '$lib/media/save/toastSaveError';
  import { ArtworkExportError, soundcloudJpeg } from '$lib/studio/artworkExport';
  import { addToast } from '$lib/stores/toasts';
  import * as m from '$paraglide/messages';

  type MediaObject = components['schemas']['MediaObject'];
  let { media, title }: { media: MediaObject; title: string } = $props();
  let preparing = $state(false);
  let preparedFile = $state<{ originalUrl: string; file: File } | null>(null);
  let currentPreparedFile = $derived(
    preparedFile?.originalUrl === media.original.url ? preparedFile.file : null,
  );

  $effect(() => {
    const originalUrl = media.original.url;
    if (preparedFile && preparedFile.originalUrl !== originalUrl) preparedFile = null;
  });

  function slug(value: string): string {
    const normalized = value
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/gu, '')
      .toLocaleLowerCase()
      .replace(/[^a-z0-9]+/gu, '-')
      .replace(/^-|-$/gu, '');
    return normalized || 'artwork';
  }

  async function prepareSoundCloud(): Promise<void> {
    if (preparing || currentPreparedFile) return;
    const sourceMedia = media;
    const sourceUrl = sourceMedia.original.url;
    preparing = true;
    try {
      const cacheKey = protectedOriginalCacheKey(sourceMedia);
      if (!cacheKey) throw new Error('missing_original');
      const original = await getOrFetchBlob(
        cacheKey,
        (signal) => fetchOriginalBlob(sourceMedia, signal),
        () => Date.now(),
      );
      const jpeg = await soundcloudJpeg(original, {
        content_type: sourceMedia.original.content_type,
        width: sourceMedia.original.width,
        height: sourceMedia.original.height,
      });
      if (media.original.url !== sourceUrl) return;
      preparedFile = {
        originalUrl: sourceUrl,
        file: new File([jpeg], `${slug(title)}-soundcloud.jpg`, { type: 'image/jpeg' }),
      };
    } catch (error) {
      if (media.original.url === sourceUrl) {
        if (error instanceof ArtworkExportError && error.reason === 'too_large') {
          addToast({ type: 'error', message: m.studio_artwork_export_too_large() });
        } else {
          toastSaveError(error);
        }
      }
    } finally {
      preparing = false;
    }
  }

  async function saveSoundCloud(): Promise<void> {
    const file = currentPreparedFile;
    if (!file) return;
    try {
      const mode = resolveSaveCapabilities()[0];
      if (mode === 'share') await shareFile(file);
      else downloadBlob(file, file.name);
      preparedFile = null;
    } catch (error) {
      toastSaveError(error);
    }
  }

  async function saveOriginal(): Promise<void> {
    try {
      const mode = resolveSaveCapabilities()[0];
      await saveMedia(mode, media, title);
    } catch (error) {
      toastSaveError(error);
    }
  }
</script>

<details class="relative">
  <summary
    class="flex min-h-11 cursor-pointer list-none items-center justify-center rounded-lg border border-border px-3 text-sm font-semibold hover:bg-surface-hover"
    >{m.studio_artwork_download()}</summary
  >
  <div
    class="absolute right-0 z-10 mt-2 grid min-w-56 gap-1 rounded-xl border border-border bg-surface p-2 shadow-xl"
  >
    <button
      class="min-h-11 rounded-lg px-3 text-left text-sm hover:bg-surface-hover disabled:opacity-60"
      type="button"
      disabled={preparing}
      onclick={() => (currentPreparedFile ? void saveSoundCloud() : void prepareSoundCloud())}
      >{preparing
        ? m.studio_artwork_preparing()
        : currentPreparedFile
          ? m.studio_artwork_save_jpeg()
          : m.studio_artwork_download_jpeg()}</button
    >
    <button
      class="min-h-11 rounded-lg px-3 text-left text-sm hover:bg-surface-hover"
      type="button"
      onpointerdown={() => prewarmMedia(media)}
      onclick={() => void saveOriginal()}>{m.studio_artwork_download_original()}</button
    >
  </div>
</details>
