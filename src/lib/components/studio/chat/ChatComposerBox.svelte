<script lang="ts">
  import { createMutation, useQueryClient } from '@tanstack/svelte-query';
  import { goto } from '$app/navigation';
  import { page } from '$app/stores';
  import { onDestroy } from 'svelte';
  import type { components } from '$lib/api/types';
  import {
    createChatMutationOptions,
    isReplyPending,
    sendChatMessage,
  } from '$lib/queries/studioChat';
  import {
    getInterviewComposer,
    rekeyInterviewComposer,
  } from '$lib/studio/chat/interviewComposer.svelte';
  import { messageLength } from '$lib/studio/chat/chatText';
  import { CHAT_LIMITS } from '$lib/studio/chat/chatLimits';
  import { sendInterviewMessage } from '$lib/studio/chat/sendInterviewMessage';
  import { artistInterviewChat, artistInterviewNew } from '$lib/studio/paths';
  import { keyboardInset } from '$lib/studio/chat/keyboardInset';
  import { describedBy } from '$lib/studio/formErrors';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { appDisplayName } from '$lib/stores/product';
  import { currentUser } from '$lib/stores/auth';
  import { addToast } from '$lib/stores/toasts';
  import { ROUTES } from '$lib/utils/routes';
  import * as m from '$paraglide/messages';

  type Message = components['schemas']['MessageOut'];
  type Chat = components['schemas']['ChatOut'];
  let {
    artistId,
    chatId,
    chat,
    messages,
  }: { artistId: string; chatId: string | null; chat?: Chat; messages: Message[] } = $props();
  const queryClient = useQueryClient();
  const session = componentSession().capture();
  let mounted = true;
  onDestroy(() => (mounted = false));
  const userId = $derived($currentUser?.id ?? '');
  const composer = $derived(getInterviewComposer(userId, chatId ?? `new:${artistId}`));
  const createChat = createMutation(() => createChatMutationOptions(queryClient, artistId));
  const controlId = $props.id();
  let length = $derived(messageLength(composer.text));
  let counterVisible = $derived(length > 3600);
  let overLimit = $derived(length > CHAT_LIMITS.message);
  let full = $derived((chat?.message_count ?? 0) >= CHAT_LIMITS.messagesPerChat);
  let error = $derived(composer.error || (overLimit ? m.studio_chat_message_too_long() : ''));
  let disabled = $derived(
    composer.pending !== null ||
      isReplyPending(messages) ||
      length === 0 ||
      overLimit ||
      full ||
      !userId,
  );
  let described = $derived(
    describedBy(
      controlId,
      [],
      [
        ...(counterVisible ? [`${controlId}-counter`] : []),
        ...(error ? [`${controlId}-error`] : []),
      ],
    ),
  );

  function submit(): void {
    if (disabled) return;
    let createdChatId: string | null = null;
    void sendInterviewMessage(composer, {
      artistId,
      chatId,
      createChat: (title) => createChat.mutateAsync(title),
      sendMessage: (id, body) =>
        sendChatMessage(queryClient, id, body, composer.pending?.createdChat ?? false),
      onChatCreated: (created) => {
        createdChatId = created.id;
        rekeyInterviewComposer(userId, `new:${artistId}`, created.id);
        if (
          session.active &&
          $page.params.id === artistId &&
          $page.route.id?.endsWith('/interview/new')
        ) {
          void goto(artistInterviewChat(artistId, created.id), {
            replaceState: true,
            keepFocus: true,
            noScroll: true,
          });
        }
      },
      isCurrent: () =>
        $page.params.id === artistId &&
        (chatId === null
          ? createdChatId !== null
            ? $page.params.chatId === createdChatId ||
              ($page.route.id?.endsWith('/interview/new') ?? false)
            : mounted && session.active && ($page.route.id?.endsWith('/interview/new') ?? false)
          : $page.params.chatId === chatId),
      notify: (message) => addToast({ type: 'error', message }),
      chatTitle: chat?.title,
    });
  }

  function onKeydown(event: KeyboardEvent): void {
    if (navigator.maxTouchPoints > 0) return;
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      submit();
    }
  }
</script>

<div
  use:keyboardInset
  class="shrink-0 border-t border-border bg-bg px-4 pt-3 md:px-6"
  style="padding-bottom: calc(max(0.75rem, var(--safe-area-bottom)) + var(--keyboard-inset, 0px));"
>
  {#if full}
    <div
      class="mx-auto mb-3 flex max-w-3xl items-center justify-between gap-3 rounded-xl bg-surface p-3 text-sm"
    >
      <span class="text-text-muted">{m.studio_chat_full()}</span>
      <a href={artistInterviewNew(artistId)} class="shrink-0 font-semibold text-accent"
        >{m.studio_chat_start_new()}</a
      >
    </div>
  {/if}
  <div class="mx-auto max-w-3xl">
    {#if counterVisible}
      <p
        id={`${controlId}-counter`}
        class="mb-1 text-right text-xs {overLimit ? 'text-danger' : 'text-text-muted'}"
        aria-live="polite"
      >
        {m.studio_chat_counter({ count: String(length), max: String(CHAT_LIMITS.message) })}
      </p>
    {/if}
    <label class="sr-only" for={`${controlId}-input`}>{m.studio_chat_placeholder()}</label>
    <div class="flex items-end gap-2">
      <textarea
        id={`${controlId}-input`}
        rows="2"
        value={composer.text}
        placeholder={m.studio_chat_placeholder()}
        aria-describedby={described}
        aria-invalid={overLimit ? 'true' : undefined}
        class="max-h-40 min-h-12 min-w-0 flex-1 resize-y rounded-2xl border border-border bg-surface px-4 py-3 text-sm text-text outline-none placeholder:text-text-muted focus:border-accent"
        oninput={(event) => composer.setText(event.currentTarget.value)}
        onkeydown={onKeydown}></textarea>
      <button
        type="button"
        class="min-h-12 rounded-2xl bg-accent px-5 py-3 text-sm font-semibold text-bg disabled:cursor-not-allowed disabled:opacity-50"
        aria-label={m.studio_chat_send()}
        {disabled}
        onclick={submit}>{composer.pending ? m.studio_chat_sending() : m.studio_chat_send()}</button
      >
    </div>
    {#if error}<p id={`${controlId}-error`} role="alert" class="mt-2 text-sm text-danger">
        {error}
      </p>{/if}
    {#if error === m.studio_chat_not_enough_tokens()}
      <a class="mt-1 inline-block text-sm text-accent underline" href={ROUTES.billing}
        >{m.studio_run_go_to_billing()}</a
      >
    {/if}
    {#if composer.pending || isReplyPending(messages)}
      <p class="mt-2 text-center text-xs text-text-muted" role="status">
        {m.studio_chat_sending()}
      </p>
    {/if}
    <p class="mt-2 text-center text-xs text-text-muted">
      {m.studio_chat_privacy_note({ brand: $appDisplayName })}
    </p>
    <p class="mt-1 text-center text-xs text-text-muted">{m.studio_chat_price_note()}</p>
  </div>
</div>
