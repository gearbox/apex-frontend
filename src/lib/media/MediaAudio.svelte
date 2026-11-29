<script lang="ts">
  import { toMediaSrc } from '$lib/media/index';
  import { createNativeMediaRecovery } from '$lib/media/nativeMediaRecovery.svelte';
  import type { components } from '$lib/api/types';

  type MediaObject = components['schemas']['MediaObject'];

  let {
    media,
    paused = $bindable(true),
    currentTime = $bindable(0),
    duration = $bindable(0),
    preload = 'metadata' as 'none' | 'metadata' | 'auto',
    onaudioelement,
    class: className = '',
  }: {
    media: MediaObject;
    paused?: boolean;
    currentTime?: number;
    duration?: number;
    preload?: 'none' | 'metadata' | 'auto';
    onaudioelement?: (element: HTMLAudioElement) => void;
    class?: string;
  } = $props();

  let audioElement = $state<HTMLAudioElement | null>(null);
  const src = $derived(toMediaSrc(media.original.url));
  const recovery = createNativeMediaRecovery({
    element: () => audioElement,
    src: () => src,
    preload: () => preload,
  });

  $effect(() => {
    if (import.meta.env.DEV && media.media_type !== 'audio') {
      console.warn('MediaAudio: received a non-audio MediaObject', media.media_type);
    }
  });

  $effect(() => {
    if (audioElement) onaudioelement?.(audioElement);
  });
</script>

<audio
  bind:this={audioElement}
  {src}
  bind:paused
  bind:currentTime
  bind:duration
  {preload}
  class={className}
  onended={() => (paused = true)}
  onerror={recovery.handleError}
></audio>
