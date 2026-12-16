<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { components } from '$lib/api/types';
  import Media from '$lib/media/Media.svelte';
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
    footer,
  }: {
    items: LibraryAssetItem[];
    fitFor: (item: LibraryAssetItem) => ArtworkFit;
    fitMessage: (fit: ArtworkFit) => string;
    busy: boolean;
    onuse: (item: LibraryAssetItem) => void;
    oncrop: (item: LibraryAssetItem) => void;
    footer?: Snippet;
  } = $props();
</script>

<div
  class="grid max-h-[45dvh] grid-cols-2 gap-3 overflow-y-auto sm:grid-cols-3"
  data-testid="library-image-grid"
>
  {#each items as item (item.asset_ref)}
    {@const fit = fitFor(item)}
    {@const filename = item.display_filename ?? item.original_filename ?? item.asset_ref}
    <article class="overflow-hidden rounded-xl border border-border bg-surface">
      <Media
        media={item.media}
        alt=""
        sizes="(min-width: 40rem) 33vw, 50vw"
        class="aspect-square w-full object-cover"
      />
      <div class="space-y-2 p-2">
        <p class="line-clamp-2 text-xs text-text-muted">
          {filename}
        </p>
        {#if fit === 'ok'}
          <button
            class="min-h-11 w-full rounded-lg bg-accent px-2 text-sm font-semibold text-bg"
            type="button"
            aria-label={m.studio_artwork_use_named({ name: filename })}
            disabled={busy}
            onclick={() => onuse(item)}>{m.studio_artwork_use()}</button
          >
        {:else if fit === 'needs_crop'}
          <button
            class="min-h-11 w-full rounded-lg border border-border px-2 text-sm"
            type="button"
            aria-label={m.studio_artwork_crop_named({ name: filename })}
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
  {#if footer}{@render footer()}{/if}
</div>
