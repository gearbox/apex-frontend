<script lang="ts">
  import { page } from '$app/stores';
  import InterviewWorkspace from '$lib/components/studio/chat/InterviewWorkspace.svelte';
  let artistId = $derived($page.params.id ?? '');
  let chatId = $derived($page.params.chatId ?? '');
</script>

{#key chatId}
  <InterviewWorkspace {artistId} {chatId} />
{/key}
