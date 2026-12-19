<script lang="ts">
  import { page } from '$app/stores';
  import CastMemberPage from '$lib/components/studio/cast/CastMemberPage.svelte';

  let memberId = $derived($page.params.id ?? '');
</script>

{#key memberId}
  <CastMemberPage id={memberId} />
{/key}
