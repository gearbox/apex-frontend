<script lang="ts">
  import { createInfiniteQuery } from '@tanstack/svelte-query';
  import { tick } from 'svelte';
  import type { components } from '$lib/api/types';
  import { currentUser } from '$lib/stores/auth';
  import { chatMessagesInfiniteQueryOptions, orderedMessages } from '$lib/queries/studioChat';
  import { getChatStreams } from '$lib/studio/chat/chatStreams.svelte';
  import { replyFailureMessage } from '$lib/studio/chat/chatErrors';
  import type { InterviewComposer } from '$lib/studio/chat/interviewComposer.svelte';
  import ChatMessageBubble from './ChatMessageBubble.svelte';
  import ChatMessageActions from './ChatMessageActions.svelte';
  import Spinner from '$lib/components/ui/Spinner.svelte';
  import * as m from '$paraglide/messages';

  type Message = components['schemas']['MessageOut'];
  let {
    chatId,
    artistId,
    artistName = '',
    composer,
    messages = $bindable<Message[]>([]),
  }: {
    chatId: string;
    artistId: string;
    artistName?: string;
    composer: InterviewComposer;
    messages?: Message[];
  } = $props();
  const messagesQuery = createInfiniteQuery(() => chatMessagesInfiniteQueryOptions(chatId));
  let ordered = $derived(orderedMessages(messagesQuery.data));
  let scrollArea: HTMLDivElement | undefined = $state();
  let atBottom = $state(true);
  let showNewReply = $state(false);
  let olderError = $state(false);
  let announcement = $state('');
  // These sets record announcement history; changing them should not rerun the effect.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const watched = new Set<string>();
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const announced = new Set<string>();
  let lastNewestPosition = 0;
  let lastStreamVersion = -1;
  let streams = $derived($currentUser?.id ? getChatStreams($currentUser.id) : undefined);

  function announce(text: string): void {
    announcement = '';
    void tick().then(() => (announcement = text));
  }

  function onScroll(): void {
    if (!scrollArea) return;
    atBottom = scrollArea.scrollHeight - scrollArea.scrollTop - scrollArea.clientHeight <= 48;
    if (atBottom) showNewReply = false;
  }

  async function showEarlier(): Promise<void> {
    if (!scrollArea || messagesQuery.isFetchingNextPage) return;
    const before = scrollArea.scrollHeight - scrollArea.scrollTop;
    olderError = false;
    try {
      await messagesQuery.fetchNextPage();
      await tick();
      if (scrollArea) scrollArea.scrollTop = scrollArea.scrollHeight - before;
    } catch {
      olderError = true;
    }
  }

  function scrollToBottom(): void {
    if (!scrollArea) return;
    scrollArea.scrollTop = scrollArea.scrollHeight;
    atBottom = true;
    showNewReply = false;
  }

  $effect(() => {
    const current = ordered;
    messages = current;
    const previousNewestPosition = lastNewestPosition;
    const newestPosition = current.at(-1)?.position ?? 0;
    const addedUser = current.some(
      (message) => message.role === 'user' && message.position > lastNewestPosition,
    );
    const streamVersion = streams?.version;
    const streamChanged = streamVersion !== undefined && streamVersion !== lastStreamVersion;
    if (streamVersion !== undefined) lastStreamVersion = streamVersion;
    for (const message of current) {
      if (message.role === 'artist' && message.status === 'pending') watched.add(message.id);
      if (
        message.role === 'artist' &&
        watched.has(message.id) &&
        message.status !== 'pending' &&
        !announced.has(message.id)
      ) {
        announced.add(message.id);
        announce(
          message.status === 'complete'
            ? m.studio_chat_reply_ready()
            : replyFailureMessage(message.error_code),
        );
      }
    }
    lastNewestPosition = Math.max(lastNewestPosition, newestPosition);
    void tick().then(() => {
      if (!scrollArea) return;
      if (atBottom || addedUser) scrollToBottom();
      else if (newestPosition > previousNewestPosition || streamChanged) showNewReply = true;
    });
  });
</script>

<div class="relative flex min-h-0 flex-1 flex-col">
  {#if messagesQuery.isPending}
    <div class="flex flex-1 items-center justify-center" role="status">
      <Spinner label={m.common_loading()} />
    </div>
  {:else if messagesQuery.isLoadingError}
    <div
      class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center"
      role="alert"
    >
      <p class="text-sm text-text-muted">{m.studio_chat_load_error()}</p>
      <button class="font-semibold text-accent" onclick={() => void messagesQuery.refetch()}
        >{m.common_retry()}</button
      >
    </div>
  {:else}
    {#if messagesQuery.isRefetchError}
      <p class="border-b border-border px-4 py-2 text-sm text-warning" role="status">
        {m.studio_chat_show_earlier_error()}
        <button class="ml-2 font-semibold" onclick={() => void messagesQuery.refetch()}
          >{m.common_retry()}</button
        >
      </p>
    {/if}
    <div
      bind:this={scrollArea}
      class="min-h-0 flex-1 overflow-y-auto px-4 py-5"
      onscroll={onScroll}
    >
      {#if messagesQuery.hasNextPage}
        <div class="mb-4 text-center">
          <button
            type="button"
            class="rounded-lg border border-border px-4 py-2 text-sm font-semibold text-text-muted disabled:opacity-50"
            disabled={messagesQuery.isFetchingNextPage}
            onclick={() => void showEarlier()}
          >
            {messagesQuery.isFetchingNextPage ? m.common_loading() : m.studio_chat_show_earlier()}
          </button>
          {#if olderError || messagesQuery.isFetchNextPageError}
            <p class="mt-2 text-sm text-warning" role="status">
              {m.studio_chat_show_earlier_error()}
              <button class="font-semibold" onclick={() => void showEarlier()}
                >{m.common_retry()}</button
              >
            </p>
          {/if}
        </div>
      {/if}
      <div role="log" aria-live="off" class="mx-auto flex max-w-3xl flex-col gap-3">
        {#if streams}
          {#each messages as message, index (message.id)}
            {#snippet messageActions()}
              <ChatMessageActions
                {message}
                {artistId}
                artistName={artistName || m.activity_memory_draft_unknown_artist()}
                textRootId={'chat-message-' + message.id}
              />
            {/snippet}
            <ChatMessageBubble
              {message}
              {artistId}
              question={message.role === 'artist'
                ? messages[index - 1]?.role === 'user'
                  ? messages[index - 1].content
                  : ''
                : ''}
              {composer}
              {streams}
              actions={message.status === 'complete' ? messageActions : undefined}
            />
          {/each}
        {/if}
      </div>
    </div>
    {#if showNewReply}
      <button
        type="button"
        class="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border border-border bg-surface px-4 py-2 text-sm font-semibold text-accent shadow-lg"
        onclick={scrollToBottom}>{m.studio_chat_new_reply()}</button
      >
    {/if}
  {/if}
  <span class="sr-only" role="status" aria-live="polite">{announcement}</span>
</div>
