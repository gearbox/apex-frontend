<script lang="ts">
  import type { components } from '$lib/api/types';
  import ChatComposerBox from './ChatComposerBox.svelte';
  import ChatThread from './ChatThread.svelte';
  import type { InterviewComposer } from '$lib/studio/chat/interviewComposer.svelte';

  let {
    chatId,
    artistId,
    chat,
    composer,
  }: {
    chatId: string;
    artistId: string;
    chat: components['schemas']['ChatOut'];
    composer: InterviewComposer;
  } = $props();
  let messages = $state<components['schemas']['MessageOut'][]>([]);
</script>

<ChatThread {chatId} {artistId} {composer} bind:messages />
<ChatComposerBox {chatId} {artistId} {chat} {messages} />
