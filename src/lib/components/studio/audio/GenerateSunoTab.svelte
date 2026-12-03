<script lang="ts">
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import type { components } from '$lib/api/types';
  import { startSunoConnect } from '$lib/queries/sunoLink';
  import type {
    SunoAccount,
    SunoGenerationState,
    SunoGenerationCreate,
  } from '$lib/queries/sunoGeneration';
  import {
    applyRememberedSunoModel,
    buildGenerationBody,
    rememberSunoModel,
    type SunoGenerateForm,
    type SunoGenerateSnapshot,
  } from '$lib/studio/sunoGenerateForm.svelte';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { addToast } from '$lib/stores/toasts';
  import { ApiRequestError } from '$lib/api/errors';
  import { sunoErrorMessage } from '$lib/integrations/sunoErrors';
  import { sunoGenerateErrorMessage } from '$lib/integrations/sunoGenerationErrors';
  import { studioTrack } from '$lib/studio/paths';
  import { appDisplayName } from '$lib/stores/product';
  import * as m from '$paraglide/messages';

  type TrackDetail = components['schemas']['TrackDetail'];
  interface OpenSnapshot {
    pair: { planVersionId: string; lyricsVersionId: string | null } | null;
    planVersionNumber: number | null;
    lyricsVersionNumber: number | null;
    instrumental: boolean;
    artistHasVoice: boolean | null;
  }
  interface AccountQuery {
    data?: SunoAccount | null;
    error: unknown;
    isPending: boolean;
    isRefetchError: boolean;
    refetch: () => Promise<unknown>;
  }

  let {
    projectId,
    trackId,
    track,
    userId,
    openSnapshot,
    generationState,
    account,
    artistError = false,
    retryArtist = () => {},
    form,
    connectBlocked = () => false,
    connectWarning = () => m.suno_leave_unsaved(),
    submitGeneration,
    onclose,
    onexport,
    onscoperequired,
  }: {
    projectId: string;
    trackId: string;
    track: TrackDetail;
    userId: string;
    openSnapshot: OpenSnapshot;
    generationState: SunoGenerationState;
    account: AccountQuery;
    artistError?: boolean;
    retryArtist?: () => void;
    form: SunoGenerateForm;
    connectBlocked?: () => boolean;
    connectWarning?: () => string;
    submitGeneration: (input: {
      key: string;
      body: SunoGenerationCreate;
    }) => Promise<{ status: 200 | 202; generation: components['schemas']['SunoGenerationOut'] }>;
    onclose: () => void;
    onexport: (pair: OpenSnapshot['pair']) => void;
    onscoperequired: () => void;
  } = $props();

  const pageSession = componentSession();
  let connectError = $state('');
  let connecting = $state(false);
  let confirmLeave = $state(false);
  let switchNote = $state(false);
  let modelApplied = $state(false);
  let retrySnapshot = $state<{ key: string; body: SunoGenerationCreate } | null>(null);
  const hasPlan = $derived(openSnapshot.pair !== null);
  const instrumental = $derived(openSnapshot.instrumental);
  const artistHasVoice = $derived(openSnapshot.artistHasVoice);
  const artistVoiceApplies = $derived(artistHasVoice === true && form.values.voice === 'artist');

  $effect(() => {
    const models = account.data?.allowed_models;
    if (modelApplied || !models) return;
    if (form.values.model === null) applyRememberedSunoModel(form, userId, models);
    modelApplied = true;
  });

  $effect(() => {
    const retry = retrySnapshot;
    const pair = openSnapshot.pair;
    const values = form.values;
    if (!retry || !pair) return;
    const body = buildGenerationBody({
      pair,
      values: { ...values },
      instrumental,
      artistHasVoice: artistHasVoice ?? false,
    });
    if (JSON.stringify(body) !== JSON.stringify(retry.body)) {
      retrySnapshot = null;
      form.forgetAttempt();
    }
  });

  async function connect(generate: boolean) {
    confirmLeave = false;
    connecting = true;
    connectError = '';
    try {
      await startSunoConnect(`${studioTrack(projectId, trackId)}?suno=generate`, { generate });
    } catch (error) {
      connectError = sunoErrorMessage(error);
    } finally {
      connecting = false;
    }
  }

  function snapshot(): SunoGenerateSnapshot {
    if (!openSnapshot.pair) throw new Error('A plan is required before generating');
    if (!instrumental && artistHasVoice === null)
      throw new Error('The artist voice must be resolved before generating');
    return {
      pair: { ...openSnapshot.pair },
      values: { ...form.values },
      instrumental,
      artistHasVoice: artistHasVoice ?? false,
    };
  }

  async function send(key: string, body: SunoGenerationCreate) {
    if (form.pending) return;
    const session = pageSession.capture();
    form.pending = true;
    form.error = null;
    try {
      await submitGeneration({ key, body });
      form.forgetAttempt();
      retrySnapshot = null;
      rememberSunoModel(userId, body.model ?? null);
      addToast({
        type: 'success',
        message: session.active
          ? m.suno_generate_started()
          : m.suno_generate_started_titled({ title: track.title }),
      });
      if (session.active) onclose();
    } catch (error) {
      const code = error instanceof ApiRequestError ? error.error : '';
      if (code === 'suno_scope_required') {
        form.forgetAttempt();
        retrySnapshot = null;
        onscoperequired();
        return;
      }
      const retryable =
        code === 'suno_unavailable' ||
        (error instanceof ApiRequestError && error.status_code >= 500) ||
        error instanceof TypeError;
      if (retryable) {
        form.rememberRetryable(key, body);
        retrySnapshot = { key, body };
      } else {
        form.forgetAttempt();
        retrySnapshot = null;
      }
      form.error = error;
    } finally {
      form.pending = false;
    }
  }

  function submit() {
    if (!openSnapshot.pair || form.pending) return;
    // Snapshot, body and idempotency key are fixed before the first await.
    const requestSnapshot = snapshot();
    const body = buildGenerationBody(requestSnapshot);
    const key = form.keyFor(body);
    void send(key, body);
  }

  function retry() {
    if (!retrySnapshot || form.pending) return;
    const { key, body } = retrySnapshot;
    void send(key, body);
  }

  function chooseGender(gender: 'male' | 'female' | null) {
    form.values.vocalGender = gender;
    if (gender !== null && artistHasVoice && form.values.voice === 'artist') {
      form.values.voice = 'none';
      switchNote = true;
    } else if (gender === null) {
      switchNote = false;
    }
  }

  function generateError(): string {
    return sunoGenerateErrorMessage(form.error);
  }

  function showExport() {
    onexport(openSnapshot.pair);
  }
</script>

<div class="space-y-4">
  <h3 class="font-semibold text-text">{m.suno_generate_title()}</h3>

  {#if account.isRefetchError}
    <p
      role="status"
      class="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning"
    >
      {m.studio_refresh_error()}
      <button type="button" class="underline" onclick={() => void account.refetch()}
        >{m.common_retry()}</button
      >
    </p>
  {/if}

  {#if generationState === 'loading'}
    <p role="status">{m.common_loading()}</p>
  {:else if generationState === 'not_connected' || generationState === 'reauth'}
    <p class="text-sm text-text-muted">
      {generationState === 'reauth'
        ? m.suno_status_reauth()
        : m.suno_explain({ product: $appDisplayName })}
    </p>
    <button
      type="button"
      class="rounded-lg bg-accent px-4 py-2 font-semibold text-bg disabled:opacity-50"
      disabled={connecting}
      onclick={() => (connectBlocked() ? (confirmLeave = true) : void connect(false))}
      >{connecting
        ? m.suno_connecting()
        : generationState === 'reauth'
          ? m.suno_reconnect()
          : m.suno_connect()}</button
    >
  {:else if generationState === 'not_allowed'}
    <p class="text-sm text-text-muted">
      {m.suno_generate_not_allowed({ product: $appDisplayName })}
    </p>
    <button
      type="button"
      class="rounded-lg bg-accent px-4 py-2 font-semibold text-bg disabled:opacity-50"
      disabled={connecting}
      onclick={() => (connectBlocked() ? (confirmLeave = true) : void connect(true))}
      >{connecting ? m.suno_connecting() : m.suno_generate_allow()}</button
    >
  {:else if generationState === 'plan_not_allowed'}
    <p role="status" class="text-sm text-text-muted">{m.suno_generate_plan_not_allowed()}</p>
  {:else if generationState === 'error'}
    <p role="alert" class="text-sm text-danger">
      {sunoErrorMessage(account.error) || m.suno_generate_error()}
    </p>
    <button type="button" class="underline" onclick={() => void account.refetch()}
      >{m.common_retry()}</button
    >
  {:else if generationState === 'ready'}
    <p class="text-sm text-text-muted">
      {m.suno_generate_disclosure({ product: $appDisplayName })}
    </p>
    {#if openSnapshot.pair}
      <p class="text-xs text-text-muted">
        {#if openSnapshot.lyricsVersionNumber !== null}
          {m.suno_generate_pair({
            plan: String(openSnapshot.planVersionNumber),
            lyrics: String(openSnapshot.lyricsVersionNumber),
          })}
        {:else}
          {m.suno_generate_pair_no_lyrics({ plan: String(openSnapshot.planVersionNumber) })}
        {/if}
      </p>
    {:else}
      <p class="text-sm text-warning">{m.suno_generate_no_plan()}</p>
    {/if}

    {#if !instrumental && artistHasVoice === null}
      {#if artistError}
        <p role="alert" class="text-sm text-danger">{m.suno_generate_artist_error()}</p>
        <button type="button" class="text-sm underline" onclick={retryArtist}
          >{m.common_retry()}</button
        >
      {:else}
        <p role="status" aria-live="polite" class="text-sm text-text-muted">
          {m.suno_generate_artist_loading()}
        </p>
      {/if}
    {/if}

    <fieldset class="space-y-2" disabled={!hasPlan || form.pending}>
      <label for="suno-generation-model" class="block text-sm font-medium"
        >{m.suno_generate_model()}</label
      >
      <select
        id="suno-generation-model"
        class="w-full rounded-lg border border-border bg-bg p-2"
        bind:value={form.values.model}
      >
        <option value={null}>{m.suno_generate_default_model()}</option>
        {#each account.data?.allowed_models ?? [] as model (model)}<option value={model}
            >{model}</option
          >{/each}
      </select>

      {#if artistHasVoice && !instrumental}
        <fieldset class="space-y-2">
          <legend class="text-sm font-medium">{m.suno_generate_voice_legend()}</legend>
          <label class="flex items-center gap-2 text-sm"
            ><input
              type="radio"
              name="suno-voice"
              value="artist"
              bind:group={form.values.voice}
            />{m.suno_generate_artist_voice()}</label
          >
          <label class="flex items-center gap-2 text-sm"
            ><input
              type="radio"
              name="suno-voice"
              value="none"
              bind:group={form.values.voice}
            />{m.suno_generate_no_voice()}</label
          >
        </fieldset>
      {/if}

      {#if artistHasVoice !== null && account.data?.can.advanced_controls && !instrumental}
        <fieldset
          class="space-y-2"
          aria-describedby={artistVoiceApplies ? 'suno-voice-note' : undefined}
          aria-disabled={artistVoiceApplies}
        >
          <legend class="text-sm font-medium">{m.suno_generate_singer_legend()}</legend>
          <div class:opacity-50={artistVoiceApplies} class="space-y-2">
            <label class="flex items-center gap-2 text-sm"
              ><input
                type="radio"
                name="suno-gender"
                checked={form.values.vocalGender === null}
                onchange={() => chooseGender(null)}
              />{m.suno_generate_any()}</label
            >
            <label class="flex items-center gap-2 text-sm"
              ><input
                type="radio"
                name="suno-gender"
                checked={form.values.vocalGender === 'male'}
                onchange={() => chooseGender('male')}
              />{m.suno_generate_male()}</label
            >
            <label class="flex items-center gap-2 text-sm"
              ><input
                type="radio"
                name="suno-gender"
                checked={form.values.vocalGender === 'female'}
                onchange={() => chooseGender('female')}
              />{m.suno_generate_female()}</label
            >
          </div>
          {#if artistVoiceApplies}<p id="suno-voice-note" class="text-xs text-text-muted">
              {m.suno_generate_voice_sets_singer()}
            </p>{/if}
          {#if switchNote}<p role="status" aria-live="polite" class="text-xs text-text-muted">
              {m.suno_generate_switched_voice()}
            </p>{/if}
        </fieldset>
      {/if}
      {#if instrumental}<p role="status" class="text-sm text-text-muted">
          {m.suno_generate_instrumental_note()}
        </p>{/if}
      {#if account.data}<p class="text-sm text-text-muted">
          {m.suno_generate_credits({ count: String(account.data.credits_remaining) })}
        </p>{/if}
    </fieldset>

    {#if form.error && generateError()}<p role="alert" class="text-sm text-danger">
        {generateError()}
      </p>{/if}
    {#if form.error instanceof ApiRequestError && form.error.error === 'suno_fields_over_limit'}<button
        type="button"
        class="text-sm font-semibold text-accent underline"
        onclick={showExport}>{m.suno_generate_export()}</button
      >{/if}
    <button
      type="button"
      disabled={!hasPlan || form.pending || (!instrumental && artistHasVoice === null)}
      class="rounded-lg bg-accent px-4 py-2 font-semibold text-bg disabled:opacity-50"
      onclick={submit}>{form.pending ? m.suno_generate_pending() : m.suno_generate_submit()}</button
    >
    {#if retrySnapshot && !form.pending}<button
        type="button"
        class="ml-2 text-sm font-semibold text-accent underline"
        onclick={retry}>{m.suno_generate_try_again()}</button
      >{/if}
  {/if}
  {#if connectError}<p role="alert" class="text-sm text-danger">{connectError}</p>{/if}
</div>

{#if confirmLeave}
  <ConfirmDialog
    title={m.suno_leave_title()}
    message={connectWarning()}
    confirmLabel={m.suno_leave_confirm()}
    isPending={connecting}
    oncancel={() => (confirmLeave = false)}
    onconfirm={() => void connect(generationState === 'not_allowed')}
  />
{/if}
