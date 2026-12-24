<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';

  onMount(() => goto('/billing?tab=buy', { replaceState: true }));
</script>
