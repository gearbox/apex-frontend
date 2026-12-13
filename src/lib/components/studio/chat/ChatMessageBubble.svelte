<script lang="ts">
  import { useQueryClient } from '@tanstack/svelte-query';
  import type { Snippet } from 'svelte';
  import type { components } from '$lib/api/types';
  import { memoryQueryOptions } from '$lib/queries/studio';
  import { ApiRequestError } from '$lib/api/errors';
  import { ROUTES } from '$lib/utils/routes';
  import { replyFailureMessage } from '$lib/studio/chat/chatErrors';
  import type { InterviewComposer } from '$lib/studio/chat/interviewComposer.svelte';
  import type { ChatStreams } from '$lib/studio/chat/chatStreams.svelte';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import Spinner from '$lib/components/ui/Spinner.svelte';
  import * as m from '$paraglide/messages';

  type Message = components['schemas']['MessageOut'];
  type Memory = components['schemas']['MemoryOut'];
  let {
    message,
    question = '',
    artistId,
    composer,
    streams,
    actions,
  }: {
    message: Message;
    question?: string;
    artistId: string;
    composer?: InterviewComposer;
    streams: ChatStreams;
    actions?: Snippet;
  } = $props();
  const queryClient = useQueryClient();
  let memoriesOpen = $state(false);
  let loadingMemories = $state(false);
  let memories = $state<
    Array<{ id: string; memory?: Memory; removed?: boolean; failed?: boolean }>
  >([]);
  let replaceOpen = $state(false);

  async function fetchMemory(id: string) {
    try {
      return { id, memory: await queryClient.fetchQuery(memoryQueryOptions(id)) };
    } catch (error) {
      return error instanceof ApiRequestError && error.status_code === 404
        ? { id, removed: true }
        : { id, failed: true };
    }
  }

  async function loadMemories() {
    if (loadingMemories || memories.length || !message.memory_ids_used.length) return;
    loadingMemories = true;
    memories = await Promise.all(message.memory_ids_used.slice(0, 10).map(fetchMemory));
    loadingMemories = false;
  }

  async function retryMemory(id: string) {
    if (loadingMemories) return;
    loadingMemories = true;
    const refreshed = await fetchMemory(id);
    memories = memories.map((item) => (item.id === id ? refreshed : item));
    loadingMemories = false;
  }

  function askAgain(): void {
    if (!composer) return;
    if (composer.text.length === 0) composer.refill(question);
    else replaceOpen = true;
  }

  function replaceDraft(): void {
    composer?.setText(question);
    replaceOpen = false;
  }

  let streamView = $derived(streams.view(message.id));
</script>

<article
  id={'chat-message-' + message.id}
  class="max-w-[min(46rem,92%)] rounded-2xl px-4 py-3 {message.role === 'user'
    ? 'ml-auto bg-accent text-bg'
    : 'mr-auto border border-border bg-surface text-text'}"
>
  {#if message.role === 'user'}
    <p data-message-text class="whitespace-pre-wrap break-words">{message.content}</p>
  {:else if message.status === 'pending'}
    {#if streamView.text && !streamView.broken}
      <p class="whitespace-pre-wrap break-words">
        {streamView.text}{#if !streamView.terminal}<span class="animate-pulse" aria-hidden="true"
            >▍</span
          >{/if}
      </p>
    {:else}
      <span
        class="inline-flex items-center gap-2 text-sm text-text-muted"
        aria-label={m.studio_chat_writing()}
      >
        <span class="flex gap-1" aria-hidden="true"
          ><i class="h-1.5 w-1.5 animate-pulse rounded-full bg-accent"></i><i
            class="h-1.5 w-1.5 animate-pulse rounded-full bg-accent [animation-delay:120ms]"
          ></i><i class="h-1.5 w-1.5 animate-pulse rounded-full bg-accent [animation-delay:240ms]"
          ></i></span
        >
        {m.studio_chat_writing()}
      </span>
    {/if}
  {:else if message.status === 'complete'}
    <p data-message-text class="whitespace-pre-wrap break-words">{message.content}</p>
    {#if message.truncated}<p class="mt-2 text-xs text-text-muted">
        {m.studio_chat_cut_short()}
      </p>{/if}
    {#if message.memory_ids_used.length > 0}
      <div class="mt-3 border-t border-border pt-2">
        <button
          type="button"
          class="text-xs font-semibold text-accent"
          aria-expanded={memoriesOpen}
          onclick={() => {
            memoriesOpen = !memoriesOpen;
            if (memoriesOpen) void loadMemories();
          }}
          >{m.studio_chat_memories_used({ count: String(message.memory_ids_used.length) })}</button
        >
        {#if memoriesOpen}
          {#if loadingMemories}<div class="py-2">
              <Spinner size="sm" label={m.common_loading()} />
            </div>
          {:else}
            <ul class="mt-2 space-y-1 text-xs">
              {#each memories as item (item.id)}
                <li>
                  {#if item.memory}<a
                      class="text-accent underline"
                      href={`${ROUTES.artists}/${artistId}`}>{item.memory.title}</a
                    >
                  {:else if item.removed}<span class="text-text-muted"
                      >{m.studio_chat_memory_removed()}</span
                    >
                  {:else if item.failed}<span class="text-text-muted">
                      {m.studio_chat_memory_load_error()}
                      <button
                        type="button"
                        class="ml-2 font-semibold text-accent underline"
                        disabled={loadingMemories}
                        onclick={() => void retryMemory(item.id)}>{m.common_retry()}</button
                      >
                    </span>
                  {:else}<span class="text-text-muted">{m.studio_chat_memory_removed()}</span>{/if}
                </li>
              {/each}
              {#if message.memory_ids_used.length > 10}<li class="text-text-muted">
                  {m.studio_chat_memories_more({
                    count: String(message.memory_ids_used.length - 10),
                  })}
                </li>{/if}
            </ul>
          {/if}
        {/if}
      </div>
    {/if}
  {:else}
    <p class="whitespace-pre-wrap break-words">{replyFailureMessage(message.error_code)}</p>
    <p class="mt-2 text-xs font-semibold text-success">{m.studio_chat_refunded()}</p>
    {#if composer && question}
      <button
        type="button"
        class="mt-3 text-sm font-semibold text-accent underline"
        onclick={askAgain}
      >
        {m.studio_chat_ask_again()}
      </button>
    {/if}
  {/if}
  {#if message.status === 'complete' && actions}
    <div class="mt-3 flex {message.role === 'user' ? 'justify-end' : 'justify-start'}">
      {@render actions()}
    </div>
  {/if}
</article>

{#if replaceOpen}
  <ConfirmDialog
    title={m.studio_chat_replace_draft()}
    message={m.studio_chat_replace_draft()}
    confirmLabel={m.studio_chat_replace()}
    cancelLabel={m.common_cancel()}
    onconfirm={replaceDraft}
    oncancel={() => (replaceOpen = false)}
  />
{/if}
