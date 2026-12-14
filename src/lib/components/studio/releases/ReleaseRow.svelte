<script lang="ts">
  import { Globe, HardDrive, MoreHorizontal } from '@lucide/svelte';
  import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
  import type { TrackRelease } from '$lib/queries/studioReleases';
  import { DESTINATIONS, formatReleaseDate, releaseHost } from '$lib/studio/releases';
  import { locale } from '$lib/stores/locale';
  import * as m from '$paraglide/messages';

  let {
    release,
    onedit,
    ondelete,
  }: {
    release: TrackRelease;
    onedit: (release: TrackRelease) => void;
    ondelete: (release: TrackRelease) => void;
  } = $props();

  let host = $derived(releaseHost(release.url));
  let destinationName = $derived.by(() => {
    if (release.destination === 'other') return m.studio_track_release_destination_other();
    if (release.destination === 'offline') return m.studio_track_release_destination_offline();
    return (
      DESTINATIONS.find((item) => item.value === release.destination)?.name ?? release.destination
    );
  });

  function menuItems() {
    return [
      { label: m.common_edit(), onclick: () => onedit(release) },
      {
        label: m.common_delete(),
        variant: 'danger' as const,
        onclick: () => ondelete(release),
      },
    ];
  }
</script>

<li class="space-y-2 p-4">
  <div class="flex min-w-0 items-start gap-3">
    <span
      class="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-text-muted"
      aria-hidden="true"
    >
      {#if release.destination === 'offline'}<HardDrive size={18} />{:else}<Globe size={18} />{/if}
    </span>
    <div class="min-w-0 flex-1 space-y-1">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span class="font-semibold text-text">{destinationName}</span>
        {#if release.label}<span class="text-sm text-text-muted">{release.label}</span>{/if}
        <span class="text-xs text-text-dim">
          {release.released_on
            ? formatReleaseDate(release.released_on, $locale)
            : m.studio_date_no_date()}
        </span>
      </div>
      {#if release.audio}
        <span
          class="inline-flex max-w-full items-center gap-1 rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 text-xs text-accent"
        >
          {m.studio_audio_version_short({ number: String(release.audio.version_number) })}
          {#if release.audio.label}<span class="truncate">· {release.audio.label}</span>{/if}
        </span>
      {/if}
      {#if release.note}<p class="line-clamp-2 whitespace-pre-wrap text-sm text-text-muted">
          {release.note}
        </p>{/if}
      {#if release.url && host}
        <a
          href={release.url}
          target="_blank"
          rel="noopener noreferrer"
          title={release.url}
          aria-label={m.studio_track_release_open_link({ host })}
          class="inline-block max-w-full truncate text-sm text-accent underline decoration-accent/40 underline-offset-2"
          >{host}</a
        >
      {/if}
    </div>
    <ContextMenu items={menuItems()}>
      {#snippet children(menu)}
        <button
          type="button"
          aria-label={m.studio_track_release_actions({ destination: destinationName })}
          aria-haspopup="menu"
          aria-expanded={menu.expanded}
          onclick={menu.toggle}
          class="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border text-text-muted hover:bg-surface-hover"
        >
          <MoreHorizontal size={18} aria-hidden="true" />
        </button>
      {/snippet}
    </ContextMenu>
  </div>
</li>
