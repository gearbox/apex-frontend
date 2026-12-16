<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { trackQueryOptions } from '$lib/queries/studioTracks';
  import TrackReleaseKitSection from './TrackReleaseKitSection.svelte';

  let trackId = $state('t1');
  const track = createQuery(() => trackQueryOptions(trackId));
</script>

<button type="button" onclick={() => (trackId = 't2')}>Switch track</button>
{#if track.data}
  <TrackReleaseKitSection projectId="p" track={track.data} projectHasArtwork />
{/if}
