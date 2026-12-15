<script lang="ts">
  import { toMediaSrc } from '$lib/media/toMediaSrc';
  import type { ArtworkOut, ArtworkOwner } from '$lib/studio/artwork';
  import { artworkChip } from '$lib/studio/artwork';
  import ArtworkDownloadMenu from './ArtworkDownloadMenu.svelte';
  import * as m from '$paraglide/messages';

  let {
    owner,
    artwork,
    title,
    canRemove = false,
    removeLabel,
    onchange,
    onremove,
  }: {
    owner: ArtworkOwner;
    artwork: ArtworkOut | null;
    title: string;
    canRemove?: boolean;
    removeLabel?: string;
    onchange: () => void;
    onremove: () => void;
  } = $props();

  let imageSrc = $derived.by(() => {
    if (!artwork) return null;
    const preferred = artwork.asset.variants.find((variant) => variant.label === 'md');
    return toMediaSrc(preferred?.url ?? artwork.asset.original.url);
  });
  let ready = $derived(artwork ? artworkChip(artwork) === 'ready' : false);
  let alt = $derived(
    owner.kind === 'track'
      ? m.studio_artwork_track_alt({ title })
      : m.studio_artwork_album_alt({ name: title }),
  );
</script>

<article class="rounded-2xl border border-border bg-surface p-4">
  <div class="flex flex-col gap-4 sm:flex-row">
    <div class="aspect-square w-full max-w-48 shrink-0 overflow-hidden rounded-xl bg-bg">
      {#if artwork && imageSrc}
        <img class="h-full w-full object-cover" src={imageSrc} {alt} loading="lazy" />
      {:else}
        <div
          class="flex h-full items-center justify-center p-4 text-center text-sm text-text-muted"
        >
          {m.studio_artwork_empty()}
        </div>
      {/if}
    </div>
    <div class="flex min-w-0 flex-1 flex-col items-start gap-3">
      {#if artwork}
        <div class="flex flex-wrap gap-2">
          {#if owner.kind === 'track' && artwork.source === 'project'}<span
              class="rounded-full bg-bg px-3 py-1 text-xs text-text-muted"
              >{m.studio_artwork_library_source()}</span
            >{/if}
          <span class="rounded-full bg-bg px-3 py-1 text-xs text-text-muted">
            {ready ? m.studio_artwork_ready() : m.studio_artwork_needs_3000()}
          </span>
        </div>
      {/if}
      <div class="mt-auto flex flex-wrap gap-2">
        <button
          class="min-h-11 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-bg"
          type="button"
          onclick={onchange}>{artwork ? m.studio_artwork_change() : m.studio_artwork_set()}</button
        >
        {#if canRemove && artwork}
          <button
            class="min-h-11 rounded-lg border border-border px-4 py-2 text-sm"
            type="button"
            onclick={onremove}
            >{removeLabel ??
              (owner.kind === 'track'
                ? m.studio_artwork_remove_track()
                : m.studio_artwork_remove())}</button
          >
        {/if}
        {#if artwork}<ArtworkDownloadMenu media={artwork.asset} {title} />{/if}
      </div>
    </div>
  </div>
</article>
