<script lang="ts">
  import ConsentRequestCard from '$lib/components/connect/ConsentRequestCard.svelte';

  let { requestId }: { requestId: string } = $props();
</script>

{#key requestId}
  <ConsentRequestCard {requestId} />
{/key}
