<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { createMutation, useQueryClient } from '@tanstack/svelte-query';
  import type { components } from '$lib/api/types';
  import Sheet from '$lib/components/shared/Sheet.svelte';
  import LibraryImageSource from '$lib/components/studio/kit/LibraryImageSource.svelte';
  import Media from '$lib/media/Media.svelte';
  import {
    addCastReferenceMutationOptions,
    patchCastReferenceMutationOptions,
  } from '$lib/queries/studioCast';
  import { castReferenceError } from '$lib/studio/castErrors';
  import {
    availableReferenceLabels,
    defaultReferenceLabel,
  } from '$lib/studio/cast/referenceLabels';
  import { localizedReferenceLabels } from '$lib/studio/cast/referenceLabelCatalog';
  import {
    createReferenceFlow,
    type ReferenceFlowMode,
    type ReferenceSource,
  } from '$lib/studio/cast/referenceFlow.svelte';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { uploadMedia } from '$lib/api/upload';
  import { invalidateAfterUpload } from '$lib/queries/library';
  import { ACCEPTED_IMAGE_TYPES } from '$lib/utils/constants';
  import { normalizeText } from '$lib/studio/normalize';
  import { codePointLength } from '$lib/studio/text';
  import { STUDIO_LIMITS } from '$lib/studio/limits';
  import { addToast } from '$lib/stores/toasts';
  import * as m from '$paraglide/messages';

  type CastMember = components['schemas']['CastMemberOut'];
  type CastReference = components['schemas']['CastReferenceOut'];
  type LibraryAssetItem = components['schemas']['LibraryAssetItem'];
  type Mode = { kind: 'add' } | { kind: 'replace'; reference: CastReference };
  type Tab = 'library' | 'device';
  const labelCatalog = localizedReferenceLabels();
  let { member, mode, onclose }: { member: CastMember; mode: Mode; onclose: () => void } = $props();

  const qc = useQueryClient();
  const session = componentSession();
  const memberId = untrack(() => member.id);
  const addMutation = createMutation(() => addCastReferenceMutationOptions(qc, memberId));
  const patchMutation = createMutation(() => patchCastReferenceMutationOptions(qc, memberId));
  const flow = createReferenceFlow({
    memberId,
    session,
    mutations: {
      upload: async (file, signal) => {
        const result = await uploadMedia(file, { signal });
        invalidateAfterUpload(qc);
        return result;
      },
      attach: (body) => addMutation.mutateAsync(body),
      replace: (referenceId, asset) => patchMutation.mutateAsync({ referenceId, patch: { asset } }),
    },
    onDone: () => onclose(),
    onLateDone: () => addToast({ type: 'success', message: m.studio_cast_reference_saved() }),
    onLateError: (error) => {
      const message = castReferenceError(error).message;
      if (message) addToast({ type: 'error', message });
    },
  });

  let tab = $state<Tab>('library');
  let step = $state<'choose' | 'label'>('choose');
  let selectedAsset = $state<{ assetRef: string; item: LibraryAssetItem | null } | null>(null);
  let file = $state<File | null>(null);
  let objectUrl = $state<string | null>(null);
  let label = $state(
    untrack(() =>
      mode.kind === 'add'
        ? defaultReferenceLabel(
            member.references.map((ref) => ref.label),
            labelCatalog,
          )
        : mode.reference.label,
    ),
  );
  let labelInput = $state<HTMLInputElement | undefined>();
  let errorMessage = $state('');
  let errorFields = $state<Partial<Record<'label' | 'asset', string>>>({});
  let labelError = $derived(errorFields.label ?? '');
  let assetError = $derived(errorFields.asset ?? '');
  let normalizedLabel = $derived(normalizeText(label));
  let labelLength = $derived(codePointLength(normalizedLabel));
  let labelTooLong = $derived(labelLength > STUDIO_LIMITS.castReferenceLabel);
  let suggestions = $derived(
    availableReferenceLabels(
      member.references.map((ref) => ref.label),
      labelCatalog,
    ),
  );
  let busy = $derived(flow.busy || addMutation.isPending || patchMutation.isPending);

  onDestroy(() => revokePreview());

  function revokePreview(): void {
    if (!objectUrl) return;
    URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }

  function resetAttempt(): void {
    flow.reset();
    revokePreview();
    file = null;
    selectedAsset = null;
    errorMessage = '';
    errorFields = {};
  }

  function setDeviceFile(next: File | null): void {
    resetAttempt();
    file = next;
    if (next) objectUrl = URL.createObjectURL(next);
    if (mode.kind === 'add' && next) step = 'label';
  }

  function chooseSuggestion(text: string): void {
    label = text;
    errorFields = { ...errorFields, label: undefined };
    errorMessage = '';
    labelInput?.focus();
  }

  function close(): void {
    if (!busy) onclose();
  }

  function chooseLibrary(item: LibraryAssetItem): void {
    if (busy) return;
    resetAttempt();
    selectedAsset = { assetRef: item.asset_ref, item };
    if (mode.kind === 'add') {
      step = 'label';
    } else {
      void replaceExisting(item.asset_ref);
    }
  }

  function applyError(error: unknown): string {
    const mapped = castReferenceError(error);
    errorFields = mapped.fields ?? (mapped.field ? { [mapped.field]: mapped.message } : {});
    errorMessage = Object.keys(errorFields).length ? '' : mapped.message;
    return mapped.message;
  }

  async function replaceExisting(assetRef: string): Promise<void> {
    const currentReference = mode.kind === 'replace' ? mode.reference : null;
    if (!currentReference) return;
    const sessionSnapshot = session.capture();
    try {
      await patchMutation.mutateAsync({
        referenceId: currentReference.id,
        patch: { asset: assetRef },
      });
      if (sessionSnapshot.active) onclose();
      else addToast({ type: 'success', message: m.studio_cast_reference_saved() });
    } catch (error) {
      const mapped = castReferenceError(error);
      if (!sessionSnapshot.active) {
        if (mapped.message) addToast({ type: 'error', message: mapped.message });
        return;
      }
      applyError(error);
    }
  }

  async function submitLabelStep(): Promise<void> {
    if (busy || mode.kind !== 'add') return;
    const normalizedLabel = normalizeText(label);
    if (!normalizedLabel) {
      errorMessage = m.studio_cast_reference_label_required();
      errorFields = { label: errorMessage };
      return;
    }
    if (codePointLength(normalizedLabel) > STUDIO_LIMITS.castReferenceLabel) return;
    label = normalizedLabel;
    errorMessage = '';
    errorFields = {};
    const currentMode: ReferenceFlowMode = { kind: 'add', label: normalizedLabel };
    const currentSource: ReferenceSource | null = file
      ? { kind: 'device', file }
      : selectedAsset
        ? { kind: 'library', assetRef: selectedAsset.assetRef }
        : null;
    if (!currentSource) return;
    const sessionSnapshot = session.capture();
    await flow.submit(currentSource, currentMode);
    if (flow.state.error && sessionSnapshot.active) applyError(flow.state.error);
  }

  async function chooseDevice(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement;
    const selected = input.files?.[0] ?? null;
    input.value = '';
    if (!selected || busy) return;
    setDeviceFile(selected);
    if (mode.kind === 'replace') {
      const source: ReferenceSource = { kind: 'device', file: selected };
      await flow.submit(source, { kind: 'replace', referenceId: mode.reference.id });
      if (flow.state.error && session.capture().active) applyError(flow.state.error);
    }
  }

  function retryReplace(): void {
    if (busy || mode.kind !== 'replace' || !file) return;
    errorMessage = '';
    errorFields = {};
    const source: ReferenceSource = { kind: 'device', file };
    void flow.submit(source, { kind: 'replace', referenceId: mode.reference.id }).then(() => {
      if (flow.state.error && session.capture().active) applyError(flow.state.error);
    });
  }
</script>

<Sheet
  ariaLabel={mode.kind === 'add'
    ? m.studio_cast_add_reference()
    : m.studio_cast_reference_replace()}
  onclose={close}
>
  <div class="space-y-4">
    {#snippet sheetErrors()}
      {#if assetError}<p id="cast-reference-asset-error" role="alert" class="text-sm text-danger">
          {assetError}
        </p>{/if}
      {#if errorMessage}<p role="alert" class="text-sm text-danger">{errorMessage}</p>{/if}
    {/snippet}
    <header class="flex items-start justify-between gap-4">
      <div>
        <h2 class="font-display text-xl font-semibold text-text">
          {mode.kind === 'add' ? m.studio_cast_add_reference() : m.studio_cast_reference_replace()}
        </h2>
        {#if mode.kind === 'replace'}<p class="mt-1 text-sm text-text-muted">
            {mode.reference.label}
          </p>{/if}
      </div>
      <button
        type="button"
        class="min-h-11 rounded-lg px-3 text-sm text-text-muted"
        disabled={busy}
        onclick={close}>{m.common_cancel()}</button
      >
    </header>

    {#if mode.kind === 'add' && step === 'label'}
      {#if selectedAsset?.item}<Media
          media={selectedAsset.item.media}
          alt=""
          class="mx-auto aspect-square max-h-52 rounded-xl object-contain"
        />
      {:else if objectUrl}<img
          src={objectUrl}
          alt=""
          class="mx-auto aspect-square max-h-52 rounded-xl object-contain"
        />{/if}
      <div>
        <label for="cast-reference-label" class="mb-2 block text-sm font-semibold text-text"
          >{m.studio_cast_reference_label()}</label
        >
        <input
          bind:this={labelInput}
          id="cast-reference-label"
          bind:value={label}
          disabled={busy}
          aria-invalid={!!labelError || labelTooLong}
          aria-describedby={`cast-reference-label-count${labelError ? ' cast-reference-label-error' : ''}`}
          oninput={() => {
            errorFields = { ...errorFields, label: undefined };
            errorMessage = '';
          }}
          class="w-full rounded-xl border border-border bg-bg px-4 py-3 text-sm text-text outline-none focus:border-accent disabled:opacity-50"
        />
        <p
          id="cast-reference-label-count"
          class="mt-1 text-xs {labelTooLong ? 'text-danger' : 'text-text-dim'}"
        >
          {labelLength} / {STUDIO_LIMITS.castReferenceLabel}
        </p>
        {#if labelError}<p
            id="cast-reference-label-error"
            role="alert"
            class="mt-1 text-sm text-danger"
          >
            {labelError}
          </p>{/if}
        {#if suggestions.length}
          <div
            class="mt-3 flex flex-wrap gap-2"
            role="group"
            aria-label={m.studio_cast_label_suggestions()}
          >
            {#each suggestions as suggestion (suggestion)}
              <button
                type="button"
                class="min-h-11 rounded-full border border-border px-3 text-xs text-text-muted"
                disabled={busy}
                onclick={() => chooseSuggestion(suggestion)}>{suggestion}</button
              >
            {/each}
          </div>
        {/if}
      </div>
      {@render sheetErrors()}
      {#if flow.state.step === 'attach_failed' && flow.state.lastSource === 'device'}
        <div
          class="space-y-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-text"
        >
          <p>{m.studio_cast_upload_kept_add()}</p>
        </div>
      {/if}
      <div
        class="flex justify-between gap-3 border-t border-border pt-3 pb-[env(safe-area-inset-bottom)]"
      >
        <button
          type="button"
          class="min-h-11 rounded-lg border border-border px-4 text-sm"
          disabled={busy}
          onclick={() => {
            step = 'choose';
            resetAttempt();
          }}>{m.common_back()}</button
        >
        <button
          type="button"
          class="min-h-11 rounded-lg bg-accent px-5 text-sm font-semibold text-bg disabled:opacity-50"
          disabled={busy || (!selectedAsset && !file) || labelTooLong}
          onclick={() => void submitLabelStep()}
          >{busy ? m.studio_saving() : m.studio_cast_add_reference()}</button
        >
      </div>
    {:else}
      <div class="flex gap-2 border-b border-border">
        <button
          type="button"
          class="min-h-11 px-3 text-sm font-semibold {tab === 'library'
            ? 'text-accent'
            : 'text-text-muted'}"
          aria-pressed={tab === 'library'}
          disabled={busy}
          onclick={() => (tab = 'library')}>{m.studio_cast_library()}</button
        >
        <button
          type="button"
          class="min-h-11 px-3 text-sm font-semibold {tab === 'device'
            ? 'text-accent'
            : 'text-text-muted'}"
          aria-pressed={tab === 'device'}
          disabled={busy}
          onclick={() => (tab = 'device')}>{m.studio_cast_device()}</button
        >
      </div>
      {#if tab === 'library'}
        <LibraryImageSource
          enabled={tab === 'library'}
          {busy}
          emptyMessage={m.studio_cast_library_empty()}
        >
          {#snippet action(item)}
            {@const filename = item.display_filename ?? item.original_filename ?? item.asset_ref}
            <button
              type="button"
              class="min-h-11 w-full rounded-lg bg-accent px-2 text-sm font-semibold text-bg disabled:opacity-50"
              aria-label={m.studio_cast_choose_image({ name: filename })}
              disabled={busy}
              onclick={() => chooseLibrary(item)}>{m.studio_cast_choose()}</button
            >
          {/snippet}
        </LibraryImageSource>
      {:else}
        <label
          class="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-border px-4 font-semibold"
        >
          {m.studio_cast_choose_device_image()}
          <input
            class="sr-only"
            type="file"
            accept={[
              ...ACCEPTED_IMAGE_TYPES,
              'image/heic',
              'image/heif',
              'image/avif',
              '.heic',
              '.heif',
              '.avif',
            ].join(',')}
            aria-label={m.studio_cast_choose_device_image()}
            disabled={busy}
            onchange={chooseDevice}
          />
        </label>
      {/if}
      {@render sheetErrors()}
      {#if flow.state.step === 'attach_failed' && flow.state.lastSource === 'device'}
        <div
          class="space-y-2 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-text"
        >
          <p>{m.studio_cast_upload_kept()}</p>
          {#if mode.kind === 'replace'}<button
              type="button"
              class="min-h-11 font-semibold text-accent"
              disabled={busy}
              onclick={retryReplace}>{m.studio_cast_try_again()}</button
            >{/if}
        </div>
      {/if}
      <div class="border-t border-border pt-3 pb-[env(safe-area-inset-bottom)]">
        <button
          type="button"
          class="min-h-11 rounded-lg border border-border px-4 text-sm"
          disabled={busy}
          onclick={close}>{m.common_cancel()}</button
        >
      </div>
    {/if}
  </div>
</Sheet>
