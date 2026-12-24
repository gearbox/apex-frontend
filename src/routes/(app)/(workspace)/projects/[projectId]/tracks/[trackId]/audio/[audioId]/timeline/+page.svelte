<script lang="ts">
  import { page } from '$app/stores';
  import TimelinePage from '$lib/components/studio/timeline/TimelinePage.svelte';
  let projectId = $derived($page.params.projectId ?? '');
  let trackId = $derived($page.params.trackId ?? '');
  let audioId = $derived($page.params.audioId ?? '');
</script>

{#key `${trackId}:${audioId}`}
  <TimelinePage {projectId} {trackId} {audioId} />
{/key}
