<script lang="ts">
  import { createInfiniteQuery, createQuery, useQueryClient } from '@tanstack/svelte-query';
  import { onDestroy } from 'svelte';
  import { page } from '$app/stores';
  import { replaceState } from '$app/navigation';
  import type { components } from '$lib/api/types';
  import { goto } from '$app/navigation';
  import { currentUser } from '$lib/stores/auth';
  import { appDisplayName } from '$lib/stores/product';
  import { artistQueryOptions } from '$lib/queries/studio';
  import {
    chatQueryOptions,
    chatsInfiniteQueryOptions,
    chatLimitReached,
    isChatFeatureOff,
  } from '$lib/queries/studioChat';
  import { memoryDraftQueryOptions } from '$lib/queries/chatMemoryDrafts';
  import { ApiRequestError } from '$lib/api/errors';
  import { getInterviewComposer } from '$lib/studio/chat/interviewComposer.svelte';
  import { getMemoryDraftFlow } from '$lib/studio/chat/chatMemoryDraftFlows.svelte';
  import { clearVisibleMemoryDraft, setVisibleMemoryDraft } from '$lib/stores/visibleMemoryDraft';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { isMemoryDraftUnavailable } from '$lib/studio/chat/chatErrors';
  import { artistInterview, artistInterviewNew } from '$lib/studio/paths';
  import { ROUTES } from '$lib/utils/routes';
  import WorkspaceTopBar from '$lib/components/layout/WorkspaceTopBar.svelte';
  import ActivityButton from '$lib/activity/ActivityButton.svelte';
  import Spinner from '$lib/components/ui/Spinner.svelte';
  import ChatList from './ChatList.svelte';
  import ChatActions from './ChatActions.svelte';
  import ChatThread from './ChatThread.svelte';
  import ChatComposerBox from './ChatComposerBox.svelte';
  import ChatMemoryDraftSheet from './ChatMemoryDraftSheet.svelte';
  import { addToast } from '$lib/stores/toasts';
  import * as m from '$paraglide/messages';

  let { artistId, chatId }: { artistId: string; chatId: string | null } = $props();
  const artist = createQuery(() => ({
    ...artistQueryOptions(artistId),
    enabled: Boolean(artistId),
  }));
  const chat = createQuery(() => ({ ...chatQueryOptions(chatId ?? ''), enabled: Boolean(chatId) }));
  const chats = createInfiniteQuery(() => ({
    ...chatsInfiniteQueryOptions(artistId),
    enabled: Boolean(artistId),
  }));
  const userId = $derived($currentUser?.id ?? '');
  const queryClient = useQueryClient();
  const pageSession = componentSession();
  const composer = $derived(getInterviewComposer(userId, chatId ?? `new:${artistId}`));
  let chatData = $derived(chatId ? chat.data : undefined);
  let workspaceTitle = $derived(chatData?.title ?? m.studio_chat_new_title());
  let threadMessages = $state<components['schemas']['MessageOut'][]>([]);
  let draftSheetOpen = $state(false);
  let draftFlow = $state<ReturnType<typeof getMemoryDraftFlow> | null>(null);
  let requestedVisibleDraftId = '';
  let handledMemoryDraftParam = '';
  let chatNotFound = $derived(
    chat.error instanceof ApiRequestError &&
      chat.error.status_code === 404 &&
      chat.error.error === 'chat_not_found',
  );
  let unavailable = $derived(
    (chatId !== null && isChatFeatureOff(chat.error)) ||
      (chats.isError && isChatFeatureOff(chats.error)),
  );
  let reachedLimit = $derived(chatLimitReached(chats.data?.pages, chats.hasNextPage));

  $effect(() => {
    const requestedDraftId = $page.url.searchParams.get('memory_draft');
    if (!requestedDraftId) {
      handledMemoryDraftParam = '';
      return;
    }
    if (handledMemoryDraftParam === requestedDraftId) return;
    handledMemoryDraftParam = requestedDraftId;
    requestedVisibleDraftId = requestedDraftId;
    setVisibleMemoryDraft(requestedDraftId);
    const url = new URL($page.url);
    url.searchParams.delete('memory_draft');
    replaceState(url, $page.state);
    if (!chatId || !userId) {
      clearVisibleMemoryDraft(requestedDraftId);
      return;
    }
    const session = pageSession.capture();
    let opened = false;
    void (async () => {
      try {
        const draft = await queryClient.fetchQuery({
          ...memoryDraftQueryOptions(requestedDraftId),
          staleTime: 0,
        });
        const ownerChat = await queryClient.fetchQuery(chatQueryOptions(draft.chat_id));
        if (
          !session.active ||
          $page.params.id !== artistId ||
          $page.params.chatId !== chatId ||
          draft.chat_id !== chatId ||
          ownerChat.artist_id !== artistId
        )
          return;
        const flow = getMemoryDraftFlow(userId, {
          messageId: draft.source_message_id,
          chatId: draft.chat_id,
          artistId,
        });
        flow.adoptDraft(draft);
        draftFlow = flow;
        draftSheetOpen = true;
        opened = true;
      } catch (error) {
        if (session.active) {
          addToast({
            type: 'error',
            message: isMemoryDraftUnavailable(error)
              ? m.studio_chat_draft_unavailable()
              : m.studio_chat_draft_load_error(),
          });
        }
      } finally {
        if (!opened) clearVisibleMemoryDraft(requestedDraftId);
      }
    })();
  });

  onDestroy(() => {
    if (requestedVisibleDraftId) clearVisibleMemoryDraft(requestedVisibleDraftId);
  });

  function deleted(): void {
    void goto(artistInterview(artistId));
  }
</script>

<svelte:head>
  <title>{workspaceTitle} — {$appDisplayName}</title>
</svelte:head>

{#if unavailable}
  <section class="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
    <h1 class="font-display text-2xl font-semibold text-text">{m.studio_chat_unavailable()}</h1>
    <a href={`${ROUTES.artists}/${encodeURIComponent(artistId)}`} class="font-semibold text-accent"
      >{m.artists_tab_diary()}</a
    >
  </section>
{:else if chatId && chat.isPending}
  <div class="flex flex-1 items-center justify-center" role="status">
    <h1 class="sr-only">{m.common_loading()}</h1>
    <Spinner label={m.common_loading()} />
  </div>
{:else if chatNotFound}
  <section
    class="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center"
    role="alert"
  >
    <h1 class="font-display text-2xl font-semibold text-text">{m.studio_chat_deleted()}</h1>
    <a href={artistInterview(artistId)} class="font-semibold text-accent"
      >{m.studio_chat_back_to_list()}</a
    >
  </section>
{:else if chatId && chat.isLoadingError}
  <section
    class="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center"
    role="alert"
  >
    <h1 class="font-display text-2xl font-semibold text-text">{m.studio_chat_load_error()}</h1>
    <button class="font-semibold text-accent" onclick={() => void chat.refetch()}
      >{m.common_retry()}</button
    >
    <a href={artistInterview(artistId)} class="text-accent">{m.studio_chat_back_to_list()}</a>
  </section>
{:else}
  <WorkspaceTopBar
    title={workspaceTitle}
    backHref={artistInterview(artistId)}
    backLabel={m.artists_tab_interview()}
  >
    {#snippet actions()}
      {#if chatData}<ChatActions chat={chatData} menu={true} ondeleted={deleted} />{/if}
    {/snippet}
  </WorkspaceTopBar>
  <header class="hidden items-center gap-3 border-b border-border px-6 py-4 md:flex">
    <a href={artistInterview(artistId)} class="text-accent">{m.artists_tab_interview()}</a>
    <span aria-hidden="true">/</span>
    <a href={`${ROUTES.artists}/${encodeURIComponent(artistId)}`} class="text-text-muted"
      >{artist.data?.name ?? m.artists_profile_eyebrow()}</a
    >
    <span aria-hidden="true">/</span>
    <span class="min-w-0 truncate font-semibold text-text">{workspaceTitle}</span>
    <div class="ml-auto flex items-center gap-3">
      {#if chatData}<ChatActions chat={chatData} menu={false} ondeleted={deleted} />{/if}
      <ActivityButton />
    </div>
  </header>
  <h1 class="sr-only">{workspaceTitle}</h1>
  <div class="flex min-h-0 flex-1">
    <aside
      aria-label={m.artists_tab_interview()}
      class="hidden w-80 shrink-0 flex-col overflow-y-auto border-r border-border p-3 lg:flex"
    >
      <div class="mb-3 flex items-center justify-between gap-2">
        <h2 class="text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">
          {m.artists_tab_interview()}
        </h2>
        {#if reachedLimit}
          <button
            type="button"
            disabled
            class="cursor-not-allowed rounded-lg px-2 py-1 text-xs text-text-muted"
            title={m.studio_chat_limit_reached()}>{m.studio_chat_new()}</button
          >
        {:else}
          <a
            class="rounded-lg px-2 py-1 text-xs font-semibold text-accent hover:bg-accent-glow"
            href={artistInterviewNew(artistId)}>{m.studio_chat_new()}</a
          >
        {/if}
      </div>
      <ChatList {artistId} compact activeChatId={chatId} showEmpty={false} />
    </aside>
    <section class="flex min-h-0 min-w-0 flex-1 flex-col">
      {#if chatData}
        <ChatThread
          chatId={chatData.id}
          {artistId}
          artistName={artist.data?.name ?? m.activity_memory_draft_unknown_artist()}
          {composer}
          bind:messages={threadMessages}
        />
      {:else}
        <div class="flex min-h-0 flex-1 items-center justify-center p-6 text-center">
          <p class="max-w-md text-sm text-text-muted">{m.studio_chat_empty()}</p>
        </div>
      {/if}
      <ChatComposerBox {artistId} {chatId} chat={chatData} messages={threadMessages} />
    </section>
  </div>
  {#if draftSheetOpen && draftFlow}
    <ChatMemoryDraftSheet
      flow={draftFlow}
      {artistId}
      mode="draft"
      onclose={() => (draftSheetOpen = false)}
    />
  {/if}
{/if}
