<script lang="ts">
  import { Pause, Play } from '@lucide/svelte';
  import type { TimelineZoom } from '$lib/studio/timeline/viewport';
  import { formatTimelineMs } from '$lib/studio/timeline/time';
  import * as m from '$paraglide/messages';

  let {
    currentMs,
    durationMs,
    paused,
    zoom,
    follow,
    ontoggle,
    onzoom,
    onfollowchange,
  }: {
    currentMs: number;
    durationMs: number;
    paused: boolean;
    zoom: TimelineZoom;
    follow: boolean;
    ontoggle: () => void;
    onzoom: (zoom: TimelineZoom) => void;
    onfollowchange: (follow: boolean) => void;
  } = $props();

  const zooms: TimelineZoom[] = [1, 2, 4, 8, 16];
</script>

<div class="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface p-2">
  <button
    type="button"
    class="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent text-bg"
    aria-label={paused ? m.audio_play() : m.audio_pause()}
    onclick={ontoggle}
  >
    {#if paused}<Play size={17} fill="currentColor" aria-hidden="true" />{:else}<Pause
        size={17}
        fill="currentColor"
        aria-hidden="true"
      />{/if}
  </button>
  <span class="min-w-28 font-mono text-xs tabular-nums text-text" aria-live="off"
    >{formatTimelineMs(currentMs)} / {formatTimelineMs(durationMs)}</span
  >
  <div class="flex flex-wrap gap-1" aria-label={m.studio_timeline_zoom()}>
    {#each zooms as level (level)}
      <button
        type="button"
        class="rounded-md px-2 py-1 text-xs {zoom === level
          ? 'bg-accent text-bg'
          : 'text-text-muted hover:bg-surface-hover'}"
        aria-label={level === 1
          ? m.studio_timeline_zoom_fit()
          : m.studio_timeline_zoom_level({ level: `${level}×` })}
        aria-pressed={zoom === level}
        onclick={() => onzoom(level)}>{level === 1 ? m.studio_timeline_fit() : `${level}×`}</button
      >
    {/each}
  </div>
  <button
    type="button"
    class="ml-auto rounded-md border border-border px-3 py-2 text-xs font-semibold text-text"
    aria-pressed={follow}
    onclick={() => onfollowchange(!follow)}>{m.studio_timeline_follow_playhead()}</button
  >
</div>
