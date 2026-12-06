<script lang="ts">
  import { createMutation, useQueryClient } from '@tanstack/svelte-query';
  import type { components } from '$lib/api/types';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import { deleteChatMutationOptions } from '$lib/queries/studioChat';
  import { chatDeleteError } from '$lib/studio/chat/chatErrors';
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
  let menuOpen = $state(false);
  let renameOpen = $state(false);
  let deleteOpen = $state(false);
  let deleteError = $state('');

  async function confirmDelete() {
    deleteError = '';
    try {
      await remove.mutateAsync();
      deleteOpen = false;
      ondeleted();
    } catch (error) {
      deleteError = chatDeleteError(error);
    }
  }
</script>

{#if menu}
  <div class="relative shrink-0">
    <button
      type="button"
      class="rounded-lg p-2 text-text-muted hover:bg-surface-hover hover:text-text"
      aria-label={m.studio_more_options()}
      aria-expanded={menuOpen}
      onclick={() => (menuOpen = !menuOpen)}>⋯</button
    >
    {#if menuOpen}
      <div
        class="absolute right-0 top-full z-20 mt-1 min-w-36 rounded-xl border border-border bg-surface p-1 shadow-xl"
      >
        <button
          type="button"
          class="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-hover"
          onclick={() => {
            menuOpen = false;
            renameOpen = true;
          }}>{m.studio_chat_rename()}</button
        >
        <button
          type="button"
          class="block w-full rounded-lg px-3 py-2 text-left text-sm text-danger hover:bg-surface-hover"
          onclick={() => {
            menuOpen = false;
            deleteError = '';
            deleteOpen = true;
          }}>{m.studio_chat_delete()}</button
        >
      </div>
    {/if}
  </div>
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
