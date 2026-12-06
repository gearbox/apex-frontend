<script lang="ts">
  import { MoreHorizontal } from '@lucide/svelte';
  import { createMutation, useQueryClient } from '@tanstack/svelte-query';
  import type { components } from '$lib/api/types';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
  import { deleteChatMutationOptions } from '$lib/queries/studioChat';
  import { chatDeleteError } from '$lib/studio/chat/chatErrors';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { addToast } from '$lib/stores/toasts';
  import RenameChatDialog from './RenameChatDialog.svelte';
  import * as m from '$paraglide/messages';

  let {
    chat,
    menu = true,
    ondeleted = () => undefined,
  }: {
    chat: components['schemas']['ChatOut'];
    menu?: boolean;
    ondeleted?: () => void;
  } = $props();
  const queryClient = useQueryClient();
  const remove = createMutation(() => deleteChatMutationOptions(queryClient, chat.id));
  const sessionTracker = componentSession();
  let renameOpen = $state(false);
  let deleteOpen = $state(false);
  let deleteError = $state('');

  async function confirmDelete() {
    const session = sessionTracker.capture();
    deleteError = '';
    try {
      await remove.mutateAsync();
      deleteOpen = false;
      if (session.active) ondeleted();
      else addToast({ type: 'success', message: m.studio_chat_deleted() });
    } catch (error) {
      deleteError = chatDeleteError(error);
    }
  }

  let menuItems = $derived([
    {
      label: m.studio_chat_rename(),
      onclick: () => {
        renameOpen = true;
      },
    },
    {
      label: m.studio_chat_delete(),
      variant: 'danger' as const,
      onclick: () => {
        deleteError = '';
        deleteOpen = true;
      },
    },
  ]);
</script>

{#if menu}
  <ContextMenu items={menuItems}>
    {#snippet children(menu)}
      <button
        type="button"
        class="rounded-lg p-2 text-text-muted hover:bg-surface-hover hover:text-text"
        aria-label={m.studio_more_options()}
        aria-haspopup="menu"
        aria-expanded={menu.expanded}
        onclick={menu.toggle}><MoreHorizontal size={18} aria-hidden="true" /></button
      >
    {/snippet}
  </ContextMenu>
{:else}
  <div class="flex items-center gap-2">
    <button
      type="button"
      class="rounded-lg px-2 py-1 text-sm text-accent"
      onclick={() => (renameOpen = true)}>{m.studio_chat_rename()}</button
    >
    <button
      type="button"
      class="rounded-lg px-2 py-1 text-sm text-danger"
      onclick={() => {
        deleteError = '';
        deleteOpen = true;
      }}>{m.studio_chat_delete()}</button
    >
  </div>
{/if}

{#if renameOpen}<RenameChatDialog {chat} onclose={() => (renameOpen = false)} />{/if}
{#if deleteOpen}
  <ConfirmDialog
    title={m.studio_chat_delete()}
    message={m.studio_chat_delete_confirm()}
    confirmLabel={m.studio_chat_delete()}
    cancelLabel={m.common_cancel()}
    tone="danger"
    isPending={remove.isPending}
    error={deleteError}
    onconfirm={() => void confirmDelete()}
    oncancel={() => (deleteOpen = false)}
  />
{/if}
