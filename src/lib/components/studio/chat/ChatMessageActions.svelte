<script lang="ts">
  import { MoreHorizontal } from '@lucide/svelte';
  import { currentUser } from '$lib/stores/auth';
  import type { components } from '$lib/api/types';
  import ContextMenu, { type ContextMenuTrigger } from '$lib/components/shared/ContextMenu.svelte';
  import { getMemoryDraftFlow } from '$lib/studio/chat/chatMemoryDraftFlows.svelte';
  import { selectedTextWithin, trackIdeaExcerpt } from '$lib/studio/chat/trackIdea';
  import ChatMemoryDraftSheet from './ChatMemoryDraftSheet.svelte';
  import TrackIdeaSheet from './TrackIdeaSheet.svelte';
  import * as m from '$paraglide/messages';

  type Message = components['schemas']['MessageOut'];
  let {
    message,
    artistId,
    artistName,
    textRootId,
  }: {
    message: Message;
    artistId: string;
    artistName: string;
    textRootId: string;
  } = $props();

  const userId = $derived($currentUser?.id ?? '');
  let draftSheetOpen = $state(false);
  let trackIdeaOpen = $state(false);
  let draftMode = $state<'draft' | 'write'>('draft');
  let draftFlow = $state<ReturnType<typeof getMemoryDraftFlow> | null>(null);
  let excerpt = $state<{ text: string; fromSelection: boolean } | null>(null);
  let capturedSelection = $state('');

  function flowForMessage() {
    return getMemoryDraftFlow(userId, {
      messageId: message.id,
      chatId: message.chat_id,
      artistId,
    });
  }

  function captureSelection(): void {
    const root = document.getElementById(textRootId)?.querySelector('[data-message-text]') ?? null;
    capturedSelection = selectedTextWithin(root, window.getSelection());
  }

  function openDraft(): void {
    const flow = flowForMessage();
    if (!flow.draftId && flow.phase === 'form' && !flow.linked) {
      flow.phase = 'requesting';
      flow.linked = true;
    }
    draftFlow = flow;
    draftMode = 'draft';
    draftSheetOpen = true;
  }

  function openManual(): void {
    draftFlow = flowForMessage();
    draftMode = 'write';
    draftSheetOpen = true;
  }

  function openTrackIdea(): void {
    excerpt = trackIdeaExcerpt(message.content, capturedSelection);
    trackIdeaOpen = true;
  }

  let menuItems = $derived.by(() => {
    const flow = flowForMessage();
    return [
      {
        label:
          flow.phase === 'saved' ? m.studio_chat_memory_saved_item() : m.studio_chat_save_memory(),
        hint: m.studio_chat_save_memory_hint(),
        disabled: flow.phase === 'saved',
        onclick: openDraft,
      },
      {
        label: m.studio_chat_write_memory(),
        hint: m.studio_chat_write_memory_hint(),
        onclick: openManual,
      },
      {
        label: m.studio_chat_track_idea(),
        hint: m.studio_chat_track_idea_hint(),
        onclick: openTrackIdea,
      },
    ];
  });

  function keydownCapture(event: KeyboardEvent): void {
    if (event.key === 'Enter' || event.key === ' ') captureSelection();
  }
</script>

<ContextMenu items={menuItems}>
  {#snippet children(menu: ContextMenuTrigger)}
    <button
      type="button"
      class="rounded-lg p-1.5 {message.role === 'user'
        ? 'text-bg/80 hover:bg-black/10 hover:text-bg'
        : 'text-text-muted hover:bg-surface-hover hover:text-text'}"
      aria-label={m.studio_chat_message_actions()}
      aria-haspopup="menu"
      aria-expanded={menu.expanded}
      onpointerdown={captureSelection}
      onkeydown={keydownCapture}
      onclick={menu.toggle}><MoreHorizontal size={18} aria-hidden="true" /></button
    >
  {/snippet}
</ContextMenu>

{#if draftSheetOpen && draftFlow}
  <ChatMemoryDraftSheet
    flow={draftFlow}
    {artistId}
    mode={draftMode}
    {message}
    onclose={() => (draftSheetOpen = false)}
  />
{/if}
{#if trackIdeaOpen && excerpt}
  <TrackIdeaSheet {artistId} {artistName} {excerpt} onclose={() => (trackIdeaOpen = false)} />
{/if}
