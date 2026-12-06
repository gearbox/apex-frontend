<script lang="ts">
  import { createMutation, useQueryClient } from '@tanstack/svelte-query';
  import { onMount } from 'svelte';
  import type { components } from '$lib/api/types';
  import Sheet from '$lib/components/shared/Sheet.svelte';
  import { renameChatMutationOptions } from '$lib/queries/studioChat';
  import { chatRenameError } from '$lib/studio/chat/chatErrors';
  import { codePointLength } from '$lib/studio/text';
  import { CHAT_LIMITS } from '$lib/studio/chat/chatLimits';
  import { normalizeText } from '$lib/studio/normalize';
  import * as m from '$paraglide/messages';

  let { chat, onclose }: { chat: components['schemas']['ChatOut']; onclose: () => void } = $props();
  const queryClient = useQueryClient();
  const rename = createMutation(() => renameChatMutationOptions(queryClient, chat.id));
  let title = $state('');
  let saving = $state(false);
  let error = $state('');

  onMount(() => (title = chat.title));

  async function save(event: SubmitEvent) {
    event.preventDefault();
    const normalized = normalizeText(title);
    if (!normalized || codePointLength(normalized) > CHAT_LIMITS.title) {
      error = normalized ? m.studio_chat_title_too_long() : m.studio_chat_title_invalid();
      return;
    }
    saving = true;
    error = '';
    try {
      await rename.mutateAsync(normalized);
      onclose();
    } catch (cause) {
      error = chatRenameError(cause);
    } finally {
      saving = false;
    }
  }
</script>

<Sheet ariaLabel={m.studio_chat_rename()} initialFocusSelector="input" {onclose}>
  <form class="space-y-4" onsubmit={save}>
    <h2 class="font-display text-lg font-semibold text-text">{m.studio_chat_rename()}</h2>
    <label class="block space-y-2 text-sm font-medium text-text">
      <span>{m.studio_memory_title_label()}</span>
      <input
        bind:value={title}
        type="text"
        autocomplete="off"
        class="w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-text outline-none focus:border-accent"
        aria-invalid={error ? 'true' : undefined}
        oninput={() => (error = '')}
      />
    </label>
    {#if error}<p role="alert" class="text-sm text-danger">{error}</p>{/if}
    <div class="flex justify-end gap-3">
      <button type="button" class="rounded-lg border border-border px-4 py-2" onclick={onclose}
        >{m.common_cancel()}</button
      >
      <button
        type="submit"
        class="rounded-lg bg-accent px-4 py-2 font-semibold text-bg disabled:opacity-50"
        disabled={saving}>{m.common_save()}</button
      >
    </div>
  </form>
</Sheet>
