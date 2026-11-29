<script lang="ts">
  import {
    createNativeMediaRecovery,
    type NativeMediaRecovery,
  } from '$lib/media/nativeMediaRecovery.svelte';

  let {
    src,
    preload = 'metadata',
    oncontroller,
    onelement,
  }: {
    src: string;
    preload?: 'none' | 'metadata' | 'auto';
    oncontroller?: (controller: NativeMediaRecovery) => void;
    onelement?: (element: HTMLAudioElement) => void;
  } = $props();

  let element = $state<HTMLAudioElement | null>(null);
  const recovery = createNativeMediaRecovery({
    element: () => element,
    src: () => src,
    preload: () => preload,
  });

  $effect(() => {
    if (element) onelement?.(element);
    oncontroller?.(recovery);
  });
</script>

<audio bind:this={element} {src} {preload} onerror={recovery.handleError}></audio>
