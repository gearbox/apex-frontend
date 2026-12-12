<script lang="ts">
  import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
  import { onDestroy } from 'svelte';
  import type { components } from '$lib/api/types';
  import { ApiRequestError } from '$lib/api/errors';
  import {
    requestMemoryDraftMutationOptions,
    memoryDraftQueryOptions,
  } from '$lib/queries/chatMemoryDrafts';
  import { createMemoryMutationOptions } from '$lib/queries/studio';
  import { fetchChatMessage } from '$lib/queries/studioChat';
  import { addToast } from '$lib/stores/toasts';
  import { ROUTES } from '$lib/utils/routes';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { MemoryDraft } from '$lib/studio/MemoryDraft.svelte';
  import type { ChatMemoryDraftFlow } from '$lib/studio/chat/chatMemoryDraftFlows.svelte';
  import { todayLocalIsoDate, type MemoryFormPayload } from '$lib/studio/memoryDraft';
  import {
    isDraftLinkError,
    memoryDraftFailureMessage,
    memoryDraftRequestError,
  } from '$lib/studio/chat/chatErrors';
  import { DRAFT_LINK_ISSUES } from '$lib/studio/chat/chatErrors';
  import { memorySaveError, validationIssues } from '$lib/studio/formErrors';
  import { setVisibleMemoryDraft, clearVisibleMemoryDraft } from '$lib/stores/visibleMemoryDraft';
  import Sheet from '$lib/components/shared/Sheet.svelte';
  import MemoryForm from '$lib/components/studio/MemoryForm.svelte';
  import Spinner from '$lib/components/ui/Spinner.svelte';
  import * as m from '$paraglide/messages';

  type Message = components['schemas']['MessageOut'];
  type MemoryFields = {
    title: string;
    body: string;
    occurred_on: string;
    themes: string[];
    imagery: string[];
    salience: number;
  };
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
  let requestStartedKey = $state('');
  let requestError = $state('');
  let requestNeedsTopUp = $state(false);
  let saveFailure: unknown = $state(null);
  let saveError = $state('');
  let linkLost = $state(false);
  let lastPayload: MemoryFormPayload | null = $state(null);
  let recoveredMessage: Message | undefined = $state();
  let currentForm = $derived(activeMode === 'write' ? flow.manualForm : flow.form);
  const draftQuery = createQuery(() => ({
    ...memoryDraftQueryOptions(flow.draftId ?? ''),
    enabled: Boolean(flow.draftId),
  }));
  let formIssues = $derived(
    validationIssues(saveFailure).filter(
      (issue) =>
        !(
          issue.path === 'from_draft_id' &&
          (DRAFT_LINK_ISSUES as readonly string[]).includes(issue.code)
        ),
    ),
  );
  let draftUnavailable = $derived(
    draftQuery.error instanceof ApiRequestError &&
      draftQuery.error.status_code === 404 &&
      draftQuery.error.error === 'memory_draft_not_found',
  );

  $effect(() => {
    if (message) recoveredMessage = message;
  });

  $effect(() => {
    if (
      activeMode !== 'write' ||
      flow.manualForm !== null ||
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
    if (draft.status === 'complete' && draft.draft) {
      const fields: MemoryFields = {
        ...draft.draft,
        occurred_on: todayLocalIsoDate(),
        salience: 3,
      };
      flow.fillFromDraft(fields);
    } else if (draft.status === 'failed') {
      flow.phase = 'failed';
    } else if (draft.status === 'pending' && flow.phase !== 'waiting') {
      flow.phase = 'drafting';
    }
  });

  $effect(() => {
    const key = flow.key;
    if (
      activeMode !== 'draft' ||
      flow.phase !== 'requesting' ||
      flow.draftId ||
      requestStartedKey === key
    )
      return;
    requestStartedKey = key;
    requestError = '';
    requestNeedsTopUp = false;
    const session = sessionTracker.capture();
    const messageId = flow.messageId;
    const inFlight = flow.requestPromise ?? request.mutateAsync({ messageId, idempotencyKey: key });
    if (!flow.requestPromise) flow.requestPromise = inFlight;
    void inFlight
      .then((draft) => {
        if (!session.active) {
          addToast({ type: 'success', message: m.studio_chat_drafting() });
          return;
        }
        flow.draftId = draft.id;
        if (draft.status === 'pending') flow.phase = 'drafting';
        else if (draft.status === 'complete' && draft.draft) {
          flow.fillFromDraft({
            ...draft.draft,
            occurred_on: todayLocalIsoDate(),
            salience: 3,
          });
        } else flow.phase = 'failed';
      })
      .catch((error: unknown) => {
        if (!session.active) {
          const messageText = memoryDraftRequestError(error);
          if (messageText) addToast({ type: 'error', message: messageText });
          return;
        }
        const apiError = error instanceof ApiRequestError ? error : null;
        if (apiError?.status_code === 409 && apiError.error === 'memory_draft_in_progress') {
          flow.phase = 'waiting';
          requestError = '';
          return;
        }
        requestError = memoryDraftRequestError(error);
        requestNeedsTopUp = apiError?.status_code === 402;
        requestStartedKey = '';
        flow.phase = 'failed';
      })
      .finally(() => {
        if (flow.requestPromise === inFlight) flow.requestPromise = null;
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
    if (flow.manualForm === null) {
      const form = new MemoryDraft('create');
      form.setBody(source.content);
      flow.manualForm = form;
    }
    flow.linked = false;
    flow.phase = 'form';
    manualMode = true;
    requestError = '';
    saveFailure = null;
    saveError = '';
    linkLost = false;
  }

  async function writeFromMessage(): Promise<void> {
    const source = await loadSourceMessage();
    if (source?.status === 'complete') openManualForm(source);
  }

  async function save(payload: MemoryFormPayload): Promise<void> {
    lastPayload = payload;
    await submitSave(payload);
  }

  async function submitSave(payload: MemoryFormPayload): Promise<void> {
    const session = sessionTracker.capture();
    const savedPayload = { ...payload, themes: [...payload.themes], imagery: [...payload.imagery] };
    flow.phase = 'saving';
    saveFailure = null;
    saveError = '';
    linkLost = false;
    try {
      await saveMemory.mutateAsync({
        artistId,
        body: {
          title: savedPayload.title,
          body: savedPayload.body,
          ...(savedPayload.occurred_on ? { occurred_on: savedPayload.occurred_on } : {}),
          themes: savedPayload.themes,
          imagery: savedPayload.imagery,
          salience: savedPayload.salience,
          ...(flow.linked && flow.draftId ? { from_draft_id: flow.draftId } : {}),
        },
      });
      addToast({
        type: 'success',
        message: m.studio_memory_saved(),
        action: { label: m.studio_chat_memory_saved_open(), href: `${ROUTES.artists}/${artistId}` },
      });
      if (session.active) {
        flow.phase = 'saved';
        onclose();
      }
    } catch (error) {
      if (!session.active) {
        const messageText = memorySaveError(error);
        if (messageText) addToast({ type: 'error', message: messageText });
        return;
      }
      flow.phase = 'form';
      if (isDraftLinkError(error)) {
        saveFailure = error;
        saveError = m.studio_chat_draft_link_lost();
        linkLost = true;
        return;
      }
      saveFailure = error;
      saveError = memorySaveError(error);
    }
  }

  function saveWithoutLink(): void {
    if (!lastPayload) return;
    flow.linked = false;
    void submitSave(lastPayload);
  }

  onDestroy(() => {
    if (flow.draftId) clearVisibleMemoryDraft(flow.draftId);
  });
</script>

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
        pending={saveMemory.isPending}
        issues={formIssues}
        error={saveError}
        onsubmit={save}
        oncancel={onclose}
      />
      {#if linkLost && lastPayload}
        <button
          type="button"
          class="mt-3 font-semibold text-accent underline"
          onclick={saveWithoutLink}>{m.studio_chat_save_without_link()}</button
        >
      {/if}
    {/if}
  {:else if draftUnavailable}
    <p class="rounded-xl border border-border bg-surface p-4 text-sm" role="alert">
      {m.studio_chat_draft_unavailable()}
    </p>
  {:else if flow.phase === 'requesting'}
    <div class="space-y-3">
      {#if request.isPending}<div class="flex items-center gap-3" role="status">
          <Spinner size="sm" label={m.studio_chat_drafting()} /><span
            >{m.studio_chat_drafting()}</span
          >
        </div>
      {:else if requestError}<p class="text-sm text-danger" role="alert">{requestError}</p>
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
          onclick={() => {
            requestStartedKey = '';
            flow.phase = 'requesting';
          }}>{m.common_retry()}</button
        >{/if}
    </div>
  {:else if flow.phase === 'waiting' || flow.phase === 'drafting'}
    <div class="space-y-3">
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
          <button
            type="button"
            class="rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-bg"
            onclick={() => flow.newAttempt()}>{m.studio_chat_draft_again()}</button
          >
        {:else if requestError}
          <button
            type="button"
            class="rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-bg"
            onclick={() => {
              requestStartedKey = '';
              requestError = '';
              flow.phase = 'requesting';
            }}>{m.common_retry()}</button
          >
        {/if}
        <button
          type="button"
          class="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold"
          onclick={() => void writeFromMessage()}>{m.studio_chat_write_memory()}</button
        >
      </div>
    </div>
  {:else if flow.phase === 'form' && currentForm}
    {#if draftQuery.isRefetchError}<p class="mb-3 text-sm text-warning" role="status">
        {m.studio_chat_draft_error()}
        <button
          type="button"
          class="ml-2 font-semibold underline"
          onclick={() => void draftQuery.refetch()}>{m.common_retry()}</button
        >
      </p>{/if}
    <MemoryForm
      draft={currentForm}
      heading={m.studio_chat_save_memory()}
      pending={saveMemory.isPending}
      issues={formIssues}
      error={saveError}
      onsubmit={save}
      oncancel={onclose}
    />
    {#if linkLost && lastPayload}
      <button
        type="button"
        class="mt-3 font-semibold text-accent underline"
        onclick={saveWithoutLink}>{m.studio_chat_save_without_link()}</button
      >
    {/if}
  {:else if flow.phase === 'saved'}
    <p role="status" class="text-sm text-success">{m.studio_memory_saved()}</p>
  {:else if draftQuery.isPending}
    <div class="flex items-center gap-3" role="status">
      <Spinner size="sm" label={m.common_loading()} /><span>{m.common_loading()}</span>
    </div>
  {:else}
    <p class="text-sm text-danger" role="alert">{requestError || m.studio_chat_draft_error()}</p>
  {/if}
</Sheet>
