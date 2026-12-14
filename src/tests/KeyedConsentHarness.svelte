<script lang="ts">
  import ConsentRequestCard from '$lib/components/connect/ConsentRequestCard.svelte';

  let { requestId, remountKey = requestId }: { requestId: string; remountKey?: string } = $props();
</script>

{#key remountKey}
  <ConsentRequestCard {requestId} />
{/key}
