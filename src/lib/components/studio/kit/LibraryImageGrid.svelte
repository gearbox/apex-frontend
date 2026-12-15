<script lang="ts">
  import type { components } from '$lib/api/types';
  import { mediaFallbackSrc } from '$lib/media/index';
  import type { ArtworkFit } from '$lib/studio/artwork';
  import * as m from '$paraglide/messages';

  type LibraryAssetItem = components['schemas']['LibraryAssetItem'];
  let {
    items,
    fitFor,
    fitMessage,
    busy,
    onuse,
    oncrop,
  }: {
    items: LibraryAssetItem[];
    fitFor: (item: LibraryAssetItem) => ArtworkFit;
    fitMessage: (fit: ArtworkFit) => string;
    busy: boolean;
    onuse: (item: LibraryAssetItem) => void;
    oncrop: (item: LibraryAssetItem) => void;
  } = $props();
</script>

<div class="grid max-h-[45dvh] grid-cols-2 gap-3 overflow-y-auto sm:grid-cols-3">
  {#each items as item (item.asset_ref)}
    {@const fit = fitFor(item)}
    {@const preview = mediaFallbackSrc(item.media, 256)}
    <article class="overflow-hidden rounded-xl border border-border bg-surface">
      {#if preview}<img
          class="aspect-square w-full object-cover"
          src={preview}
          alt=""
          loading="lazy"
        />{:else}<div class="aspect-square bg-bg"></div>{/if}
      <div class="space-y-2 p-2">
        <p class="line-clamp-2 text-xs text-text-muted">
          {item.display_filename ?? item.original_filename ?? item.asset_ref}
        </p>
        {#if fit === 'ok'}
          <button
            class="min-h-11 w-full rounded-lg bg-accent px-2 text-sm font-semibold text-bg"
            type="button"
            disabled={busy}
            onclick={() => onuse(item)}>{m.studio_artwork_use()}</button
          >
        {:else if fit === 'needs_crop'}
          <button
            class="min-h-11 w-full rounded-lg border border-border px-2 text-sm"
            type="button"
            disabled={busy}
            onclick={() => oncrop(item)}>{m.studio_artwork_crop()}</button
          >
        {:else}
          <button
            class="min-h-11 w-full rounded-lg border border-border px-2 text-left text-xs text-text-muted"
            type="button"
            disabled
            aria-label={fitMessage(fit)}>{fitMessage(fit)}</button
          >
        {/if}
      </div>
    </article>
  {/each}
</div>
