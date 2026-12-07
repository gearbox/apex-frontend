<script lang="ts">
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import SunoControlsFields from '$lib/components/studio/suno/SunoControlsFields.svelte';
  import { createQuery, useQueryClient } from '@tanstack/svelte-query';
  import { tick, onMount, untrack } from 'svelte';
  import type { components } from '$lib/api/types';
  import { startSunoConnect } from '$lib/queries/sunoLink';
  import { sunoVoiceQueryOptions, type SunoVoice } from '$lib/queries/sunoVoices';
  import type {
    SunoAccount,
    SunoGenerationState,
    SunoGenerationCreate,
  } from '$lib/queries/sunoGeneration';
  import {
    acceptPendingPrefill,
    applyPlanPrefill,
    buildGenerationBody,
    effectiveVoice,
    readRememberedSunoModel,
    rememberSunoModel,
    type GenerateOpenSnapshot,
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
  import SunoVoicePicker from './SunoVoicePicker.svelte';

  type TrackDetail = components['schemas']['TrackDetail'];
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
    statusError = null,
    onretrystatus = () => {},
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
    initialPicker = false,
  }: {
    projectId: string;
    trackId: string;
    track: TrackDetail;
    userId: string;
    openSnapshot: GenerateOpenSnapshot;
    generationState: SunoGenerationState;
    statusError?: unknown;
    onretrystatus?: () => void;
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
    onexport: (pair: GenerateOpenSnapshot['pair']) => void;
    onscoperequired: () => void;
    initialPicker?: boolean;
  } = $props();

  const pageSession = componentSession();
  const qc = useQueryClient();
  let connectError = $state('');
  let connecting = $state(false);
  let confirmLeave = $state(false);
  let switchNote = $state(false);
  let pickerOpen = $state(false);
  let normalizedArtistNote = $state(false);
  let artistRadio: HTMLInputElement | undefined = $state();
  let noVoiceRadio: HTMLInputElement | undefined = $state();
  let pickedVoiceRadio: HTMLInputElement | undefined = $state();
  let retrySnapshot = $state<{ key: string; body: SunoGenerationCreate } | null>(null);
  const hasPlan = $derived(openSnapshot.pair !== null);
  const pendingForOpenPlan = $derived(
    form.pendingPrefill !== null &&
      form.pendingPrefill.planVersionId === openSnapshot.pair?.planVersionId
      ? form.pendingPrefill
      : null,
  );
  const instrumental = $derived(openSnapshot.instrumental);
  const artistVoiceId = $derived(openSnapshot.artistVoiceId);
  const voicesAllowed = $derived(account.data?.can.voices ?? false);
  const advancedControls = $derived(account.data?.can.advanced_controls ?? false);
  const artistVoice = createQuery(() =>
    sunoVoiceQueryOptions(qc, artistVoiceId ?? null, voicesAllowed && !instrumental),
  );
  const effective = $derived(
    effectiveVoice(form.values.voice, {
      artistVoiceId: artistVoiceId ?? null,
      voicesAllowed,
    }),
  );
  const voiceApplies = $derived(effective.kind !== 'none');

  function prefillPlanOptions() {
    const accountData = account.data;
    if (!accountData) return;
    untrack(() =>
      applyPlanPrefill(form, openSnapshot, {
        allowedModels: accountData.allowed_models,
        rememberedModel: readRememberedSunoModel(userId),
      }),
    );
  }

  function acceptPendingPlanOptions() {
    const accountData = account.data;
    if (!accountData) return;
    acceptPendingPrefill(form, openSnapshot, {
      allowedModels: accountData.allowed_models,
      rememberedModel: readRememberedSunoModel(userId),
    });
  }

  $effect(() => {
    const accountData = account.data;
    if (!accountData) return;
    prefillPlanOptions();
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
      artistVoiceId: artistVoiceId ?? null,
      voicesAllowed,
      advancedControls,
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
    if (!instrumental && artistVoiceId === undefined)
      throw new Error('The artist voice must be resolved before generating');
    return {
      pair: { ...openSnapshot.pair },
      values: { ...form.values },
      instrumental,
      artistVoiceId: artistVoiceId ?? null,
      voicesAllowed,
      advancedControls,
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
    form.markEdited();
    if (gender !== null && voiceApplies) {
      form.values.voice = { kind: 'none' };
      switchNote = true;
    } else if (gender === null) {
      switchNote = false;
    }
  }

  async function focusEffectiveVoice() {
    await tick();
    if (effective.kind === 'artist') artistRadio?.focus();
    else if (effective.kind === 'voice') pickedVoiceRadio?.focus();
    else noVoiceRadio?.focus();
  }

  function chooseVoice(voice: SunoVoice) {
    if (!pickerOpen) return;
    form.lastPickedVoice = { id: voice.id, name: voice.name };
    const normalized = voice.id === artistVoiceId;
    form.values.voice = normalized
      ? { kind: 'artist' }
      : { kind: 'voice', id: voice.id, name: voice.name };
    normalizedArtistNote = normalized;
    pickerOpen = false;
    void focusEffectiveVoice();
  }

  function cancelPicker() {
    pickerOpen = false;
    void tick().then(() => document.getElementById('suno-choose-voice')?.focus());
  }

  onMount(() => {
    if (initialPicker && voicesAllowed && !instrumental) pickerOpen = true;
  });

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
      {sunoErrorMessage(statusError) || m.suno_generate_error()}
    </p>
    <button type="button" class="underline" onclick={onretrystatus}>{m.common_retry()}</button>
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

    {#if !instrumental && artistVoiceId === undefined}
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
        value={form.values.model ?? ''}
        onchange={(event) => {
          const selected = (event.currentTarget as HTMLSelectElement).value;
          form.values.model = selected === '' ? null : selected;
          form.markEdited();
        }}
      >
        <option value="">{m.suno_generate_default_model()}</option>
        {#each account.data?.allowed_models ?? [] as model (model)}<option value={model}
            >{model}</option
          >{/each}
      </select>
      {#if form.planModelUnavailable}<p role="status" class="text-sm text-warning">
          {m.suno_generate_prefill_model_unavailable({
            model: form.planModelUnavailable,
            fallback: form.values.model ?? m.suno_generate_default_model(),
          })}
        </p>{/if}

      {#if !instrumental && (voicesAllowed || artistVoiceId !== null)}
        <fieldset class="space-y-2" disabled={!hasPlan || form.pending}>
          <legend class="text-sm font-medium">{m.suno_generate_voice_legend()}</legend>
          {#if artistVoiceId !== null && artistVoiceId !== undefined}
            <label class="flex items-center gap-2 text-sm">
              <input
                bind:this={artistRadio}
                id="suno-voice-artist"
                type="radio"
                name="suno-voice"
                checked={effective.kind === 'artist'}
                aria-describedby={!voicesAllowed ? 'suno-voices-no-plan' : undefined}
                disabled={!voicesAllowed}
                onchange={() => (form.values.voice = { kind: 'artist' })}
              />
              {#if artistVoice.data?.name}
                {m.suno_generate_voice_artist_named({ name: artistVoice.data.name })}
              {:else}
                {m.suno_generate_artist_voice()}
              {/if}
            </label>
            {#if artistVoice.data === null}
              <p class="ml-6 text-xs text-warning">{m.suno_generate_voice_artist_missing()}</p>
              <p class="ml-6 text-xs text-text-muted">{m.suno_generate_voice_artist_hint()}</p>
            {/if}
          {/if}
          <label class="flex items-center gap-2 text-sm">
            <input
              bind:this={noVoiceRadio}
              id="suno-voice-none"
              type="radio"
              name="suno-voice"
              checked={effective.kind === 'none'}
              onchange={() => (form.values.voice = { kind: 'none' })}
            />
            {m.suno_generate_no_voice()}
          </label>
          {#if form.lastPickedVoice !== null && voicesAllowed}
            <label class="flex items-center gap-2 text-sm">
              <input
                bind:this={pickedVoiceRadio}
                id="suno-voice-picked"
                type="radio"
                name="suno-voice"
                checked={effective.kind === 'voice'}
                onchange={() => {
                  if (form.lastPickedVoice) {
                    form.values.voice = { kind: 'voice', ...form.lastPickedVoice };
                  }
                }}
              />
              {m.suno_generate_voice_picked({ name: form.lastPickedVoice.name })}
            </label>
          {/if}
          {#if !voicesAllowed}
            <p id="suno-voices-no-plan" class="ml-6 text-xs text-text-muted">
              {m.suno_generate_voice_no_plan()}
            </p>
          {/if}
          {#if voicesAllowed}
            <button
              id="suno-choose-voice"
              type="button"
              class="text-sm font-semibold text-accent underline"
              aria-expanded={pickerOpen}
              aria-controls="suno-voice-picker"
              onclick={() => (pickerOpen = true)}
            >
              {m.suno_generate_voice_choose()}
            </button>
          {/if}
          {#if normalizedArtistNote}
            <p role="status" aria-live="polite" class="text-xs text-text-muted">
              {m.suno_generate_voice_artist_normalized()}
            </p>
          {/if}
        </fieldset>
        {#if pickerOpen}
          <SunoVoicePicker
            selectedId={form.values.voice.kind === 'artist'
              ? (artistVoiceId ?? null)
              : form.values.voice.kind === 'voice'
                ? form.values.voice.id
                : null}
            artistVoiceId={artistVoiceId ?? null}
            onselect={chooseVoice}
            oncancel={cancelPicker}
          />
        {/if}
      {/if}

      {#if artistVoiceId !== undefined && !instrumental && (advancedControls || form.values.vocalGender !== null)}
        <fieldset
          class="space-y-2 disabled:opacity-60"
          disabled={!advancedControls || !hasPlan || form.pending}
          aria-describedby={[
            voiceApplies ? 'suno-voice-note' : '',
            !advancedControls ? 'suno-generation-controls-not-on-plan' : '',
          ]
            .filter(Boolean)
            .join(' ') || undefined}
          aria-disabled={voiceApplies || !advancedControls || !hasPlan || form.pending}
        >
          <legend class="text-sm font-medium">{m.suno_generate_singer_legend()}</legend>
          <div class:opacity-50={voiceApplies} class="space-y-2">
            <label class="flex items-center gap-2 text-sm"
              ><input
                type="radio"
                name="suno-gender"
                checked={form.values.vocalGender === null}
                disabled={!advancedControls || !hasPlan || form.pending}
                onchange={() => chooseGender(null)}
              />{m.suno_generate_any()}</label
            >
            <label class="flex items-center gap-2 text-sm"
              ><input
                type="radio"
                name="suno-gender"
                checked={form.values.vocalGender === 'male'}
                disabled={!advancedControls || !hasPlan || form.pending}
                onchange={() => chooseGender('male')}
              />{m.suno_generate_male()}</label
            >
            <label class="flex items-center gap-2 text-sm"
              ><input
                type="radio"
                name="suno-gender"
                checked={form.values.vocalGender === 'female'}
                disabled={!advancedControls || !hasPlan || form.pending}
                onchange={() => chooseGender('female')}
              />{m.suno_generate_female()}</label
            >
          </div>
          {#if voiceApplies}<p id="suno-voice-note" class="text-xs text-text-muted">
              {m.suno_generate_voice_sets_singer()}
            </p>{/if}
          {#if switchNote}<p role="status" aria-live="polite" class="text-xs text-text-muted">
              {m.suno_generate_switched_voice()}
            </p>{/if}
        </fieldset>
      {/if}
      {#if hasPlan}
        <SunoControlsFields
          bind:value={form.values.controls}
          idPrefix="suno-generation-controls"
          advancedAllowed={advancedControls}
          disabled={!hasPlan || form.pending}
          onedit={() => form.markEdited()}
        />
      {/if}
      {#if instrumental}<p role="status" class="text-sm text-text-muted">
          {m.suno_generate_instrumental_note()}
        </p>{/if}
      {#if account.data}<p class="text-sm text-text-muted">
          {m.suno_generate_credits({ count: String(account.data.credits_remaining) })}
        </p>{/if}
    </fieldset>

    {#if pendingForOpenPlan}
      <p role="status" class="flex flex-wrap items-center gap-2 text-sm text-text-muted">
        {m.suno_generate_prefill_pending({
          version: String(pendingForOpenPlan.versionNumber ?? ''),
        })}
        <button
          type="button"
          class="font-semibold text-accent underline"
          disabled={form.pending}
          onclick={acceptPendingPlanOptions}>{m.suno_generate_prefill_use()}</button
        >
      </p>
    {/if}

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
      disabled={!hasPlan || form.pending || (!instrumental && artistVoiceId === undefined)}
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
