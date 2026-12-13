<script lang="ts">
  import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
  import { onDestroy } from 'svelte';
  import type { components } from '$lib/api/types';
  import { ApiRequestError } from '$lib/api/errors';
  import {
    requestMemoryDraftMutationOptions,
    memoryDraftQueryOptions,
    pendingMemoryDraftForMessage,
  } from '$lib/queries/chatMemoryDrafts';
  import { createMemoryMutationOptions } from '$lib/queries/studio';
  import { fetchChatMessage } from '$lib/queries/studioChat';
  import { addToast } from '$lib/stores/toasts';
  import { ROUTES } from '$lib/utils/routes';
  import { componentSession } from '$lib/utils/sessionTracker';
  import type { ChatMemoryDraftFlow } from '$lib/studio/chat/chatMemoryDraftFlows.svelte';
  import type { MemoryFormPayload } from '$lib/studio/memoryDraft';
  import {
    isDraftLinkError,
    DRAFT_LINK_ISSUES,
    memoryDraftFailureMessage,
    memoryDraftRequestError,
    isMemoryDraftUnavailable,
  } from '$lib/studio/chat/chatErrors';
  import { memorySaveError, validationIssues } from '$lib/studio/formErrors';
  import { setVisibleMemoryDraft, clearVisibleMemoryDraft } from '$lib/stores/visibleMemoryDraft';
  import Sheet from '$lib/components/shared/Sheet.svelte';
  import MemoryForm from '$lib/components/studio/MemoryForm.svelte';
  import Spinner from '$lib/components/ui/Spinner.svelte';
  import * as m from '$paraglide/messages';

  type Message = components['schemas']['MessageOut'];
  let {
    flow,
    artistId,
    mode,
    message,
    onclose,
  }: {
    flow: ChatMemoryDraftFlow;
    artistId: string;
    mode: 'draft' | 'write';
    message?: Message;
    onclose: () => void;
  } = $props();

  const queryClient = useQueryClient();
  const sessionTracker = componentSession();
  const request = createMutation(() => requestMemoryDraftMutationOptions(queryClient, flow.chatId));
  const saveMemory = createMutation(() => createMemoryMutationOptions(queryClient));
  let manualMode = $state(false);
  let activeMode = $derived(manualMode ? 'write' : mode);
  let manualLoadMessageId = $state('');
  let recoveredMessage: Message | undefined = $state();
  let currentForm = $derived(activeMode === 'write' ? flow.manualForm : flow.form);
  let activeError = $derived(activeMode === 'write' ? flow.manualError : flow.aiError);
  let requestError = $derived(memoryDraftRequestError(flow.aiError));
  let requestNeedsTopUp = $derived(
    flow.aiError instanceof ApiRequestError && flow.aiError.status_code === 402,
  );
  let linkLost = $derived(activeMode === 'draft' && isDraftLinkError(flow.aiError));
  let saveError = $derived(
    linkLost ? m.studio_chat_draft_link_lost() : memorySaveError(activeError),
  );
  const draftQuery = createQuery(() => ({
    ...memoryDraftQueryOptions(flow.draftId ?? ''),
    enabled: Boolean(flow.draftId),
  }));
  let formIssues = $derived(
    validationIssues(activeError).filter(
      (issue) =>
        !(
          issue.path === 'from_draft_id' &&
          (DRAFT_LINK_ISSUES as readonly string[]).includes(issue.code)
        ),
    ),
  );
  let draftUnavailable = $derived(isMemoryDraftUnavailable(draftQuery.error));

  $effect(() => {
    if (message) recoveredMessage = message;
  });

  $effect(() => {
    if (
      activeMode !== 'write' ||
      flow.manualPhase !== 'idle' ||
      manualLoadMessageId === flow.messageId
    )
      return;
    manualLoadMessageId = flow.messageId;
    void writeFromMessage();
  });

  $effect(() => {
    const draftId = flow.draftId;
    if (!draftId) return;
    setVisibleMemoryDraft(draftId);
    return () => clearVisibleMemoryDraft(draftId);
  });

  $effect(() => {
    const draft = draftQuery.data;
    if (!draft) return;
    flow.adoptDraft(draft);
  });

  $effect(() => {
    const phase = flow.phase;
    const draftId = flow.draftId;
    const key = flow.key;
    if (activeMode !== 'draft' || phase !== 'requesting' || draftId !== null || !key) return;
    const session = sessionTracker.capture();
    void flow
      .request({
        request: request.mutateAsync,
        findPendingDraft: (messageId) => pendingMemoryDraftForMessage(queryClient, messageId),
      })
      .then(() => {
        if (!session.active && flow.phase === 'failed') {
          const messageText = memoryDraftRequestError(flow.aiError);
          if (messageText) addToast({ type: 'error', message: messageText });
        }
      });
  });

  async function loadSourceMessage(): Promise<Message | undefined> {
    if (recoveredMessage) return recoveredMessage;
    try {
      recoveredMessage = await fetchChatMessage(queryClient, flow.messageId);
      return recoveredMessage;
    } catch {
      return undefined;
    }
  }

  function openManualForm(source: Message): void {
    flow.openManual(source);
    manualMode = true;
  }

  async function writeFromMessage(): Promise<void> {
    const source = await loadSourceMessage();
    if (source?.status === 'complete') openManualForm(source);
  }

  async function save(payload: MemoryFormPayload): Promise<void> {
    const session = sessionTracker.capture();
    const saveMode = activeMode;
    const outcome =
      saveMode === 'write'
        ? await flow.saveManual(payload, { create: saveMemory.mutateAsync })
        : await flow.saveDraft(payload, { create: saveMemory.mutateAsync });
    if (outcome === 'saved') {
      addToast({
        type: 'success',
        message: m.studio_memory_saved(),
        action: { label: m.studio_chat_memory_saved_open(), href: `${ROUTES.artists}/${artistId}` },
      });
      if (session.active) onclose();
    } else if (outcome === 'failed' && !session.active) {
      const error = saveMode === 'write' ? flow.manualError : flow.aiError;
      const messageText = memorySaveError(error);
      if (messageText) addToast({ type: 'error', message: messageText });
    }
  }

  function saveWithoutLink(): void {
    if (!currentForm) return;
    const payload = currentForm.toPayload();
    flow.dropLink();
    void save(payload);
  }

  onDestroy(() => {
    if (flow.draftId) clearVisibleMemoryDraft(flow.draftId);
  });
</script>

{#snippet draftReadNotice()}
  {#if draftQuery.isError && !draftUnavailable}
    <p class="text-sm text-warning" role="alert">
      {m.studio_chat_draft_load_error()}
      <button
        type="button"
        class="ml-2 font-semibold underline"
        onclick={() => void draftQuery.refetch()}>{m.common_retry()}</button
      >
    </p>
  {/if}
{/snippet}

<Sheet ariaLabel={m.studio_chat_save_memory()} {onclose} panelClass="max-w-2xl">
  <div class="mb-4 flex items-center justify-between gap-3">
    <h2 class="font-display text-xl font-semibold">{m.studio_chat_save_memory()}</h2>
    <button
      type="button"
      class="rounded-lg border border-border px-3 py-2 text-sm"
      onclick={onclose}>{m.common_close()}</button
    >
  </div>

  {#if activeMode === 'write'}
    {#if currentForm}
      <MemoryForm
        draft={currentForm}
        heading={m.studio_chat_write_memory()}
        pending={flow.manualPhase === 'saving'}
        issues={formIssues}
        error={saveError}
        onsubmit={save}
        oncancel={onclose}
      />
    {:else}
      <div class="flex items-center gap-3" role="status">
        <Spinner size="sm" label={m.common_loading()} /><span>{m.common_loading()}</span>
      </div>
    {/if}
  {:else if draftUnavailable}
    <p class="rounded-xl border border-border bg-surface p-4 text-sm" role="alert">
      {m.studio_chat_draft_unavailable()}
    </p>
  {:else if flow.phase === 'requesting'}
    <div class="space-y-3">
      {#if requestError}<p class="text-sm text-danger" role="alert">{requestError}</p>
      {:else}<div class="flex items-center gap-3" role="status">
          <Spinner size="sm" label={m.studio_chat_drafting()} /><span
            >{m.studio_chat_drafting()}</span
          >
        </div>{/if}
      {#if requestNeedsTopUp}<a
          class="inline-block text-sm text-accent underline"
          href={ROUTES.billing}>{m.studio_run_go_to_billing()}</a
        >{/if}
      {#if requestError}<button
          type="button"
          class="font-semibold text-accent underline"
          onclick={() => flow.retryRequest()}>{m.common_retry()}</button
        >{/if}
    </div>
  {:else if flow.phase === 'waiting'}
    <div class="space-y-3">
      <div class="flex items-center gap-3" role="status">
        <Spinner size="sm" label={m.studio_chat_draft_in_progress()} /><span
          >{m.studio_chat_draft_in_progress()}</span
        >
      </div>
      <p class="text-sm text-text-muted">{m.studio_chat_drafting_note()}</p>
    </div>
  {:else if flow.phase === 'drafting'}
    <div class="space-y-3">
      {@render draftReadNotice()}
      <div class="flex items-center gap-3" role="status">
        <Spinner size="sm" label={m.studio_chat_drafting()} /><span>{m.studio_chat_drafting()}</span
        >
      </div>
      <p class="text-sm text-text-muted">{m.studio_chat_drafting_note()}</p>
    </div>
  {:else if flow.phase === 'failed'}
    <div class="space-y-4">
      <p class="text-sm text-danger" role="alert">
        {draftQuery.data?.status === 'failed'
          ? memoryDraftFailureMessage(draftQuery.data.error_code)
          : requestError || memoryDraftFailureMessage(null)}
      </p>
      {#if draftQuery.data?.status === 'failed'}<p class="text-xs font-semibold text-success">
          {m.studio_chat_refunded()}
        </p>{/if}
      {#if requestNeedsTopUp}<a class="text-sm text-accent underline" href={ROUTES.billing}
          >{m.studio_run_go_to_billing()}</a
        >{/if}
      <div class="flex flex-wrap gap-2">
        {#if draftQuery.data?.status === 'failed'}
          <div class="flex flex-col items-start gap-1">
            <button
              type="button"
              class="rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-bg"
              onclick={() => flow.newAttempt()}>{m.studio_chat_draft_again()}</button
            >
            <p class="text-xs text-text-muted">{m.studio_chat_save_memory_hint()}</p>
          </div>
        {:else if requestError}
          <button
            type="button"
            class="rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-bg"
            onclick={() => flow.retryRequest()}>{m.common_retry()}</button
          >
        {/if}
        <button
          type="button"
          class="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold"
          onclick={() => void writeFromMessage()}>{m.studio_chat_write_memory()}</button
        >
      </div>
    </div>
  {:else if (flow.phase === 'form' || flow.phase === 'saving') && currentForm}
    {@render draftReadNotice()}
    <MemoryForm
      draft={currentForm}
      heading={m.studio_chat_save_memory()}
      pending={flow.phase === 'saving'}
      issues={formIssues}
      error={saveError}
      onsubmit={save}
      oncancel={onclose}
    />
    {#if linkLost}
      <button
        type="button"
        class="mt-3 font-semibold text-accent underline"
        onclick={saveWithoutLink}>{m.studio_chat_save_without_link()}</button
      >
    {/if}
  {:else if flow.phase === 'saved'}
    <p role="status" class="text-sm text-success">{m.studio_memory_saved()}</p>
  {:else}
    {#if flow.aiError}
      <p class="text-sm text-danger" role="alert">{requestError}</p>
    {:else}
      <div class="flex items-center gap-3" role="status">
        <Spinner size="sm" label={m.common_loading()} /><span>{m.common_loading()}</span>
      </div>
    {/if}
  {/if}
</Sheet>
