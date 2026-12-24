<script lang="ts">
  import { createInfiniteQuery } from '@tanstack/svelte-query';
  import { page } from '$app/stores';
  import {
    chatsInfiniteQueryOptions,
    chatLimitReached,
    isChatFeatureOff,
  } from '$lib/queries/studioChat';
  import { appDisplayName } from '$lib/stores/product';
  import ChatList from '$lib/components/studio/chat/ChatList.svelte';
  import { artistInterviewNew } from '$lib/studio/paths';
  import { ROUTES } from '$lib/utils/routes';
  import * as m from '$paraglide/messages';

  let artistId = $derived($page.params.id ?? '');
  const chats = createInfiniteQuery(() => chatsInfiniteQueryOptions(artistId));
  let items = $derived(chats.data?.pages.flatMap((item) => item.items) ?? []);
  let reachedLimit = $derived(chatLimitReached(chats.data?.pages, chats.hasNextPage));
  let unavailable = $derived(chats.isError && isChatFeatureOff(chats.error));
</script>

<svelte:head>
  <title>{m.artists_tab_interview()} — {$appDisplayName}</title>
</svelte:head>

{#if unavailable}
  <section
    class="mx-auto flex min-h-[40vh] max-w-xl flex-col items-center justify-center gap-3 px-5 text-center"
  >
    <h2 class="font-display text-xl font-semibold text-text">{m.studio_chat_unavailable()}</h2>
    <a href={`${ROUTES.artists}/${encodeURIComponent(artistId)}`} class="font-semibold text-accent"
      >{m.artists_tab_diary()}</a
    >
  </section>
{:else}
  <section class="space-y-5" aria-labelledby="artist-interview-heading">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h2 id="artist-interview-heading" class="font-display text-xl font-semibold text-text">
        {m.artists_tab_interview()}
      </h2>
      {#if reachedLimit}
        <div class="flex flex-col items-end gap-1">
          <button
            type="button"
            disabled
            class="cursor-not-allowed rounded-xl bg-surface px-4 py-2.5 text-sm font-semibold text-text-muted"
            >{m.studio_chat_new()}</button
          >
          <span class="text-xs text-text-muted">{m.studio_chat_limit_reached()}</span>
        </div>
      {:else}
        <a
          href={artistInterviewNew(artistId)}
          class="rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-bg"
          >{m.studio_chat_new()}</a
        >
      {/if}
    </div>
    {#if items.length === 0 && chats.isSuccess}
      <div class="rounded-2xl border border-border bg-surface p-5">
        <p class="text-sm text-text-muted">{m.studio_chat_empty()}</p>
        <p class="mt-3 text-xs leading-relaxed text-text-muted">
          {m.studio_chat_privacy_note({ brand: $appDisplayName })}
        </p>
      </div>
    {/if}
    <ChatList {artistId} showEmpty={false} />
  </section>
{/if}
