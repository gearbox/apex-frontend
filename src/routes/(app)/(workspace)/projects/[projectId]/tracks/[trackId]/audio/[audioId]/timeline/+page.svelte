<script lang="ts">
  import { page } from '$app/stores';
  import TimelinePage from '$lib/components/studio/timeline/TimelinePage.svelte';
  import { currentUser } from '$lib/stores/auth';
  import * as m from '$paraglide/messages';
  let projectId = $derived($page.params.projectId ?? '');
  let trackId = $derived($page.params.trackId ?? '');
  let audioId = $derived($page.params.audioId ?? '');
  let userId = $derived($currentUser?.id);
</script>

{#if userId}
  {#key `${userId}:${trackId}:${audioId}`}
    <TimelinePage {projectId} {trackId} {audioId} {userId} />
  {/key}
{:else}
  <p role="status" class="py-10 text-center">{m.common_loading()}</p>
{/if}
