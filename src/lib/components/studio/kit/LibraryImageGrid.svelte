<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { components } from '$lib/api/types';
  import Media from '$lib/media/Media.svelte';
  type LibraryAssetItem = components['schemas']['LibraryAssetItem'];
  let {
    items,
    action,
    footer,
  }: {
    items: LibraryAssetItem[];
    action: import('svelte').Snippet<[LibraryAssetItem]>;
    footer?: Snippet;
  } = $props();
</script>

<div
  class="grid max-h-[45dvh] grid-cols-2 gap-3 overflow-y-auto sm:grid-cols-3"
  data-testid="library-image-grid"
>
  {#each items as item (item.asset_ref)}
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
        {@render action(item)}
      </div>
    </article>
  {/each}
  {#if footer}{@render footer()}{/if}
</div>
