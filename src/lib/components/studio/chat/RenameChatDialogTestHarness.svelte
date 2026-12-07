<script lang="ts">
  import type { components } from '$lib/api/types';
  import RenameChatDialog from './RenameChatDialog.svelte';

  let { chat, onclose }: { chat: components['schemas']['ChatOut']; onclose: () => void } = $props();
  let open = $state(true);
</script>

{#if open}
  <RenameChatDialog
    {chat}
    onclose={() => {
      open = false;
      onclose();
    }}
  />
{/if}
