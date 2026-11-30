<script lang="ts">
  import { onDestroy } from 'svelte';
  import { Pause, Play } from '@lucide/svelte';
  import MediaAudio from '$lib/media/MediaAudio.svelte';
  import { claimAudioFocus, releaseAudioFocus } from '$lib/media/audioFocus';
  import type { components } from '$lib/api/types';
  import { formatCountdown } from '$lib/utils/format';
  import AudioSeekSlider from './AudioSeekSlider.svelte';
  import AudioWaveform from './AudioWaveform.svelte';
  import * as m from '$paraglide/messages';

  type MediaObject = components['schemas']['MediaObject'];

  let {
    media,
    variant,
    label,
    preload: preloadOverride,
    class: className = '',
  }: {
    media: MediaObject;
    variant: 'full' | 'compact';
    label?: string;
    preload?: 'none' | 'metadata' | 'auto';
    class?: string;
  } = $props();

  let audioElement: HTMLAudioElement | null = $state(null);
  let paused = $state(true);
  let currentTime = $state(0);
  let duration = $state(0);
  const owner = Symbol('audio-player');
  const preload = $derived(preloadOverride ?? (variant === 'full' ? 'metadata' : 'none'));
  const safeDuration = $derived(Number.isFinite(duration) && duration > 0 ? duration : 0);
  const safeCurrentTime = $derived(Number.isFinite(currentTime) ? currentTime : 0);

  function pauseForFocus() {
    audioElement?.pause();
    if (!audioElement) paused = true;
  }

  function togglePlayback() {
    if (!paused) {
      audioElement?.pause();
      return;
    }
    if (!audioElement) return;
    claimAudioFocus(owner, pauseForFocus);
    void audioElement.play().catch(() => releaseAudioFocus(owner));
  }

  function seek(time: number) {
    currentTime = time;
    if (audioElement) audioElement.currentTime = time;
  }

  $effect(() => {
    if (paused) releaseAudioFocus(owner);
  });

  onDestroy(() => {
    audioElement?.pause();
    releaseAudioFocus(owner);
  });
</script>

<div
  class="flex min-w-0 items-center gap-3 {className}"
  role={label ? 'group' : undefined}
  aria-label={label}
>
  <MediaAudio
    {media}
    {preload}
    bind:paused
    bind:currentTime
    bind:duration
    onaudioelement={(element) => (audioElement = element)}
    class="hidden"
  />
  <button
    type="button"
    class="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent text-bg hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    aria-label={paused ? m.audio_play() : m.audio_pause()}
    onclick={togglePlayback}
  >
    {#if paused}<Play size={18} fill="currentColor" />{:else}<Pause
        size={18}
        fill="currentColor"
      />{/if}
  </button>
  {#if variant === 'full'}
    <div class="min-w-0 flex-1">
      <AudioWaveform
        assetRef={media.asset_ref ?? ''}
        currentTime={safeCurrentTime}
        duration={safeDuration}
        onseek={seek}
      />
      <div class="mt-1 flex justify-between font-mono text-xs tabular-nums text-text-muted">
        <span>{formatCountdown(safeCurrentTime * 1000)}</span>
        <span>{formatCountdown(safeDuration * 1000)}</span>
      </div>
    </div>
  {:else}
    <div class="min-w-0 flex-1">
      <div class="mb-1 flex justify-between font-mono text-[11px] tabular-nums text-text-muted">
        <span>{formatCountdown(safeCurrentTime * 1000)}</span>
        <span>{formatCountdown(safeDuration * 1000)}</span>
      </div>
      <AudioSeekSlider
        variant="compact"
        currentTime={safeCurrentTime}
        duration={safeDuration}
        onseek={seek}
      />
    </div>
  {/if}
</div>
