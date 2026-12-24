<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { ROUTES } from '$lib/utils/routes';

  onMount(() => goto(ROUTES.billingTopUp, { replaceState: true }));
</script>
