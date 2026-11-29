<script lang="ts">
  import AudioPlayer from './AudioPlayer.svelte';
  import type { components } from '$lib/api/types';

  let {
    first,
    second,
  }: { first: components['schemas']['MediaObject']; second: components['schemas']['MediaObject'] } =
    $props();
</script>

<AudioPlayer media={first} variant="compact" label="First track" />
<AudioPlayer media={second} variant="compact" label="Second track" />
