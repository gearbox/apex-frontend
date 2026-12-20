<script lang="ts">
  import { page } from '$app/stores';
  import CastNewPage from '$lib/components/studio/cast/CastNewPage.svelte';

  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
  const rawPerformerFor = $derived($page.url.searchParams.get('performer_for') ?? '');
  const performerFor = $derived(UUID.test(rawPerformerFor) ? rawPerformerFor : '');
</script>

{#key performerFor}
  <CastNewPage {performerFor} />
{/key}
