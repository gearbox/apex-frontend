<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { peaksQueryOptions } from '$lib/media/peaks';
  import AudioSeekSlider from './AudioSeekSlider.svelte';

  let {
    assetRef,
    currentTime,
    duration,
    onseek,
  }: {
    assetRef: string;
    currentTime: number;
    duration: number;
    onseek: (time: number) => void;
  } = $props();

  const peaksQuery = createQuery(() => ({
    ...peaksQueryOptions(assetRef),
    enabled: Boolean(assetRef),
  }));
</script>

<AudioSeekSlider
  variant="full"
  {currentTime}
  {duration}
  peaks={peaksQuery.data?.peaks ?? null}
  {onseek}
/>
