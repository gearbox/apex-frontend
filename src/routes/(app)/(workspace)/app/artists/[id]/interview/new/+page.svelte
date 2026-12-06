<script lang="ts">
  import { page } from '$app/stores';
  import InterviewWorkspace from '$lib/components/studio/chat/InterviewWorkspace.svelte';
  let artistId = $derived($page.params.id ?? '');
</script>

{#key `${artistId}:new`}
  <InterviewWorkspace {artistId} chatId={null} />
{/key}
