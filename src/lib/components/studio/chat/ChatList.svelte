<script lang="ts">
  import { createInfiniteQuery } from '@tanstack/svelte-query';
  import { chatsInfiniteQueryOptions } from '$lib/queries/studioChat';
  import { artistInterviewChat } from '$lib/studio/paths';
  import { formatRelativeDate } from '$lib/utils/format';
  import { CHAT_LIMITS } from '$lib/studio/chat/chatLimits';
  import ChatActions from './ChatActions.svelte';
  import Spinner from '$lib/components/ui/Spinner.svelte';
  import * as m from '$paraglide/messages';

  let {
    artistId,
    compact = false,
    activeChatId = null,
    showEmpty = true,
  }: {
    artistId: string;
    compact?: boolean;
    activeChatId?: string | null;
    showEmpty?: boolean;
  } = $props();
  const chats = createInfiniteQuery(() => chatsInfiniteQueryOptions(artistId));
  let items = $derived(chats.data?.pages.flatMap((page) => page.items) ?? []);
  let reachedLimit = $derived(items.length >= CHAT_LIMITS.chatsPerArtist && !chats.hasNextPage);
</script>

<section class="min-w-0" aria-label={m.artists_tab_interview()}>
  {#if chats.isPending}
    <div class="flex justify-center py-6" role="status"><Spinner label={m.common_loading()} /></div>
  {:else if chats.isLoadingError}
    <div class="rounded-xl border border-border p-4 text-sm text-text-muted" role="alert">
      <p>{m.studio_chat_send_error()}</p>
      <button class="mt-2 font-semibold text-accent" onclick={() => void chats.refetch()}>
        {m.common_retry()}
      </button>
    </div>
  {:else}
    {#if reachedLimit}
      <p class="mb-3 rounded-xl bg-surface p-3 text-xs text-text-muted">
        {m.studio_chat_limit_reached()}
      </p>
    {/if}
    <nav aria-label={m.artists_tab_interview()} class="space-y-1">
      {#each items as chat (chat.id)}
        <div
          class="flex items-start gap-1 rounded-xl border border-transparent {activeChatId ===
          chat.id
            ? 'border-border bg-accent-glow'
            : 'hover:bg-surface-hover'}"
        >
          <a
            href={artistInterviewChat(artistId, chat.id)}
            aria-current={activeChatId === chat.id ? 'page' : undefined}
            class="min-w-0 flex-1 rounded-xl px-3 py-3 {compact ? 'text-sm' : ''}"
          >
            <span class="block truncate font-medium text-text">{chat.title}</span>
            <span class="mt-1 flex flex-wrap gap-x-2 text-xs text-text-muted">
              <span>{m.studio_chat_message_count({ count: String(chat.message_count) })}</span>
              <time datetime={chat.updated_at}>{formatRelativeDate(chat.updated_at)}</time>
            </span>
          </a>
          <ChatActions {chat} />
        </div>
      {/each}
    </nav>
    {#if chats.isFetchNextPageError}
      <div class="mt-3 rounded-lg bg-surface p-3 text-sm text-text-muted" role="status">
        {m.studio_chat_send_error()}
        <button class="ml-2 font-semibold text-accent" onclick={() => void chats.fetchNextPage()}>
          {m.common_retry()}
        </button>
      </div>
    {/if}
    {#if chats.hasNextPage}
      <button
        type="button"
        class="mt-3 w-full rounded-xl border border-border px-3 py-2 text-sm font-semibold text-text-muted disabled:opacity-50"
        disabled={chats.isFetchingNextPage}
        onclick={() => void chats.fetchNextPage()}
      >
        {chats.isFetchingNextPage ? m.common_loading() : m.studio_chat_load_more()}
      </button>
    {/if}
    {#if showEmpty && items.length === 0 && !chats.isRefetchError}
      <p class="py-4 text-sm text-text-muted">{m.studio_chat_empty()}</p>
    {/if}
    {#if chats.isRefetchError}
      <p class="mt-3 rounded-lg bg-surface p-3 text-sm text-text-muted" role="status">
        {m.studio_chat_send_error()}
        <button class="ml-2 font-semibold text-accent" onclick={() => void chats.refetch()}
          >{m.common_retry()}</button
        >
      </p>
    {/if}
  {/if}
</section>
