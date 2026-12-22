<script lang="ts">
  import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
  import { goto } from '$app/navigation';
  import type { components } from '$lib/api/types';
  import { artistsQueryOptions, studioKeys } from '$lib/queries/studio';
  import {
    castMemberQueryOptions,
    deleteCastMemberMutationOptions,
    deleteCastReferenceMutationOptions,
    patchCastMemberMutationOptions,
    patchCastReferenceMutationOptions,
    reorderCastReferenceMutationOptions,
  } from '$lib/queries/studioCast';
  import CastMemberForm, {
    type CastMemberFormPayload,
    type CastMemberFormValue,
  } from './CastMemberForm.svelte';
  import CastReferenceGrid from './CastReferenceGrid.svelte';
  import CastLooksSection from './CastLooksSection.svelte';
  import AddReferenceSheet from './AddReferenceSheet.svelte';
  import DeleteCastMemberDialog from './DeleteCastMemberDialog.svelte';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import EntityNameDialog from '$lib/components/shared/EntityNameDialog.svelte';
  import Media from '$lib/media/Media.svelte';
  import Spinner from '$lib/components/ui/Spinner.svelte';
  import {
    isCastMemberNotFound,
    castDeleteError,
    castMemberSaveError,
    castReferenceError,
    castReorderError,
    isCastMemberInUse,
    isCastReferenceNotFound,
    isInvalidOrder,
  } from '$lib/studio/castErrors';
  import { castCover } from '$lib/studio/cast/castCover';
  import { artistMonogram } from '$lib/studio/artists';
  import { artistProfile } from '$lib/studio/paths';
  import { normalizeBlock, normalizeText } from '$lib/studio/normalize';
  import { codePointLength } from '$lib/studio/text';
  import { STUDIO_LIMITS } from '$lib/studio/limits';
  import { componentSession, createSessionTracker } from '$lib/utils/sessionTracker';
  import { ROUTES } from '$lib/utils/routes';
  import { addToast } from '$lib/stores/toasts';
  import * as m from '$paraglide/messages';

  type CastMember = components['schemas']['CastMemberOut'];
  type CastReference = components['schemas']['CastReferenceOut'];
  type ReferenceSheetMode = { kind: 'add' } | { kind: 'replace'; reference: CastReference };

  let { id }: { id: string } = $props();
  const qc = useQueryClient();
  const pageSession = componentSession();
  const renameSession = createSessionTracker();
  const memberQuery = createQuery(() => castMemberQueryOptions(id));
  const artistsQuery = createQuery(artistsQueryOptions);
  const patchMutation = createMutation(() => patchCastMemberMutationOptions(qc, id));
  const deleteMutation = createMutation(() => deleteCastMemberMutationOptions(qc, id));
  const patchReferenceMutation = createMutation(() => patchCastReferenceMutationOptions(qc, id));
  const deleteReferenceMutation = createMutation(() => deleteCastReferenceMutationOptions(qc, id));
  const reorderMutation = createMutation(() => reorderCastReferenceMutationOptions(qc, id));

  let member = $derived(memberQuery.data);
  let memberGone = $derived(!!member && isCastMemberNotFound(memberQuery.error));
  let artists = $derived(artistsQuery.data?.items ?? []);
  let performingArtists = $derived(
    artists.filter((artist) => artist.performer_cast_member_id === id),
  );
  let initializedId = $state('');
  let editing = $state(false);
  let saving = $state(false);
  let formValue = $state<CastMemberFormValue>({ name: '', appearance: '', description: '' });
  let formFields = $state<Partial<Record<'name' | 'appearance' | 'description', string>>>({});
  let formMessage = $state('');
  let savedEarlier = $state(false);
  let sheetMode = $state<ReferenceSheetMode | null>(null);
  let renameReference = $state<CastReference | null>(null);
  let renameValue = $state('');
  let renameError = $state('');
  let removeReference = $state<CastReference | null>(null);
  let removeReferenceError = $state('');
  let reorderMessage = $state('');
  let lastMove = $state<{ referenceId: string; move: 'cover' | 'earlier' | 'later' } | null>(null);
  let deleteOpen = $state(false);
  let deleteBlocked = $state(false);
  let deleteBlockers = $state<number | null>(null);
  let deleteError = $state('');

  $effect(() => {
    if (!member || initializedId === member.id) return;
    initializedId = member.id;
    reorderMessage = '';
    lastMove = null;
    formValue = {
      name: member.name,
      appearance: member.appearance ?? '',
      description: member.description ?? '',
    };
  });

  function cachedMember(): CastMember | undefined {
    return qc.getQueryData<CastMember>(studioKeys.castMember(id)) ?? memberQuery.data;
  }

  function currentForm(snapshot: CastMemberFormPayload): boolean {
    return (
      normalizeText(formValue.name) === snapshot.name &&
      (normalizeText(formValue.appearance) || null) === snapshot.appearance &&
      (normalizeBlock(formValue.description) ?? null) === snapshot.description
    );
  }

  function beginEdit(): void {
    const current = cachedMember();
    if (!current) return;
    formValue = {
      name: current.name,
      appearance: current.appearance ?? '',
      description: current.description ?? '',
    };
    formFields = {};
    formMessage = '';
    savedEarlier = false;
    editing = true;
  }

  async function saveMember(snapshot: CastMemberFormPayload): Promise<void> {
    const server = cachedMember();
    if (!server || saving) return;
    formFields = {};
    formMessage = '';
    savedEarlier = false;
    const patch: components['schemas']['CastMemberPatch'] = {};
    if (server.name !== snapshot.name) patch.name = snapshot.name;
    if (server.appearance !== snapshot.appearance) patch.appearance = snapshot.appearance;
    if (server.description !== snapshot.description) patch.description = snapshot.description;
    if (!Object.keys(patch).length) {
      editing = false;
      return;
    }

    const session = pageSession.capture();
    saving = true;
    try {
      await patchMutation.mutateAsync(patch);
      if (!session.active) {
        addToast({ type: 'success', message: m.studio_cast_saved() });
        return;
      }
      if (currentForm(snapshot)) {
        editing = false;
        addToast({ type: 'success', message: m.studio_cast_saved() });
      } else {
        savedEarlier = true;
      }
    } catch (error) {
      const mapped = castMemberSaveError(error);
      if (!session.active) {
        if (mapped.message) addToast({ type: 'error', message: mapped.message });
        return;
      }
      formFields = mapped.fields;
      formMessage = mapped.message;
    } finally {
      if (session.active) saving = false;
    }
  }

  function openRename(reference: CastReference): void {
    renameSession.invalidate();
    renameReference = reference;
    renameValue = reference.label;
    renameError = '';
  }

  async function saveRename(): Promise<void> {
    const reference = renameReference;
    const label = normalizeText(renameValue);
    if (!reference || !label || codePointLength(label) > STUDIO_LIMITS.castReferenceLabel) return;
    const latest = cachedMember()?.references.find((item) => item.id === reference.id);
    if (!latest) {
      renameReference = null;
      return;
    }
    if (latest.label === label) {
      renameReference = null;
      return;
    }
    const session = pageSession.capture();
    const dialogSession = renameSession.capture();
    renameError = '';
    try {
      await patchReferenceMutation.mutateAsync({ referenceId: reference.id, patch: { label } });
      if (session.active && dialogSession.active) renameReference = null;
      else addToast({ type: 'success', message: m.studio_cast_reference_renamed() });
    } catch (error) {
      const mapped = castReferenceError(error).message;
      if (!session.active || !dialogSession.active) {
        if (mapped) addToast({ type: 'error', message: mapped });
        return;
      }
      renameError = mapped;
    }
  }

  async function moveReference(intent: {
    referenceId: string;
    move: 'cover' | 'earlier' | 'later';
  }): Promise<void> {
    if (!cachedMember()?.references.some((reference) => reference.id === intent.referenceId)) {
      reorderMessage = '';
      lastMove = null;
      return;
    }
    const session = pageSession.capture();
    reorderMessage = '';
    lastMove = intent;
    try {
      await reorderMutation.mutateAsync(intent);
      if (session.active) lastMove = null;
    } catch (error) {
      const message = castReorderError(error);
      if (!session.active) {
        if (message) addToast({ type: 'error', message });
        return;
      }
      if (isInvalidOrder(error)) {
        lastMove = null;
        await memberQuery.refetch().catch(() => undefined);
        if (session.active) reorderMessage = message;
      } else {
        reorderMessage = message;
      }
    }
  }

  function retryMove(): void {
    const intent = lastMove;
    if (!intent) return;
    if (!cachedMember()?.references.some((reference) => reference.id === intent.referenceId)) {
      reorderMessage = '';
      lastMove = null;
      return;
    }
    void moveReference(intent);
  }

  async function confirmRemoveReference(): Promise<void> {
    const reference = removeReference;
    if (!reference) return;
    const session = pageSession.capture();
    removeReferenceError = '';
    try {
      await deleteReferenceMutation.mutateAsync(reference.id);
      if (session.active) removeReference = null;
      else addToast({ type: 'success', message: m.studio_cast_reference_removed_toast() });
    } catch (error) {
      const mapped = castReferenceError(error).message;
      if (!session.active) {
        if (mapped) addToast({ type: 'error', message: mapped });
        return;
      }
      if (isCastReferenceNotFound(error)) {
        addToast({ type: 'info', message: mapped });
        removeReference = null;
      } else {
        removeReferenceError = mapped;
      }
    }
  }

  async function removeMember(): Promise<void> {
    const current = member;
    if (!current) return;
    const session = pageSession.capture();
    deleteBlocked = false;
    deleteBlockers = null;
    deleteError = '';
    try {
      await deleteMutation.mutateAsync();
      if (!session.active) {
        addToast({ type: 'success', message: m.studio_cast_deleted({ name: current.name }) });
        return;
      }
      addToast({ type: 'success', message: m.studio_cast_deleted({ name: current.name }) });
      await goto(ROUTES.cast);
    } catch (error) {
      if (isCastMemberNotFound(error)) {
        if (!session.active) {
          addToast({
            type: 'success',
            message: m.studio_cast_already_deleted({ name: current.name }),
          });
          return;
        }
        qc.removeQueries({ queryKey: studioKeys.castMember(id), exact: true });
        addToast({
          type: 'success',
          message: m.studio_cast_already_deleted({ name: current.name }),
        });
        await goto(ROUTES.cast);
        return;
      }
      const mapped = castDeleteError(error);
      if (session.active && isCastMemberInUse(error)) {
        await artistsQuery.refetch().catch(() => undefined);
      }
      if (!session.active) {
        if (mapped.message) addToast({ type: 'error', message: mapped.message });
        return;
      }
      deleteBlocked = isCastMemberInUse(error);
      deleteBlockers = mapped.blockers;
      deleteError = mapped.message;
    }
  }

  let cover = $derived(member ? castCover(member) : null);
  let usedLooks = $derived.by(() => {
    const target = removeReference;
    const current = member;
    if (!target || !current) return 0;
    return current.looks.filter((look) => look.reference_ids.includes(target.id)).length;
  });
</script>

<svelte:head>
  <title>{member?.name ?? m.studio_cast_title()} — {m.studio_cast_title()}</title>
</svelte:head>

<section class="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 md:px-8 md:py-10">
  {#if memberQuery.isPending}
    <h1 class="sr-only">{m.studio_cast_title()}</h1>
    <div class="flex min-h-64 items-center justify-center" role="status">
      <Spinner size="2xl" label={m.common_loading()} />
    </div>
  {:else if memberQuery.isLoadingError && isCastMemberNotFound(memberQuery.error)}
    <header class="space-y-4">
      <h1 class="font-display text-3xl font-semibold text-text">{m.studio_cast_not_found()}</h1>
      <a
        href={ROUTES.cast}
        class="inline-flex min-h-11 items-center text-sm font-semibold text-accent underline"
        >{m.studio_cast_back()}</a
      >
    </header>
  {:else if memberQuery.isLoadingError || !member}
    <div class="max-w-lg rounded-2xl border border-border bg-surface p-6 text-center" role="alert">
      <h1 class="font-display text-2xl font-semibold text-text">
        {m.studio_cast_load_error_title()}
      </h1>
      <p class="mt-2 text-sm text-text-muted">{m.studio_cast_load_error()}</p>
      <button
        type="button"
        class="mt-5 min-h-11 rounded-xl bg-accent px-4 font-semibold text-bg"
        onclick={() => void memberQuery.refetch()}>{m.common_retry()}</button
      >
    </div>
  {:else}
    <header class="flex flex-wrap items-center gap-4">
      {#if cover}
        <Media
          media={cover}
          alt=""
          sizes="5rem"
          class="h-20 w-20 shrink-0 rounded-2xl object-cover"
        />
      {:else}
        <span
          class="grid h-20 w-20 shrink-0 place-items-center rounded-2xl bg-accent-glow font-display text-2xl font-bold text-accent"
          aria-hidden="true">{artistMonogram(member.name)}</span
        >
      {/if}
      <div class="min-w-0 flex-1">
        <h1
          class="truncate font-display text-3xl font-semibold tracking-tight text-text md:text-4xl"
        >
          {member.name}
        </h1>
        <p class="mt-1 text-sm text-text-muted">
          {m.studio_cast_references_count({ count: String(member.references.length) })}
        </p>
        {#if performingArtists.length}
          <p class="mt-2 flex flex-wrap items-center gap-x-2 text-sm text-text-muted">
            <span>{m.studio_cast_performs()}</span>
            {#each performingArtists as artist, index (artist.id)}
              {#if index > 0}<span aria-hidden="true">·</span>{/if}
              <a class="font-semibold text-accent underline" href={artistProfile(artist.id)}
                >{artist.name}</a
              >
            {/each}
          </p>
        {/if}
      </div>
      <a
        href={ROUTES.cast}
        class="inline-flex min-h-11 items-center rounded-lg border border-border px-4 text-sm font-semibold"
        >{m.studio_cast_back()}</a
      >
    </header>

    {#if memberGone}
      <div
        role="status"
        class="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-text"
      >
        {m.studio_cast_member_gone()}
        <a href={ROUTES.cast} class="ml-2 font-semibold text-accent underline">
          {m.studio_cast_back()}
        </a>
      </div>
    {:else if memberQuery.isRefetchError}
      <div
        role="status"
        class="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-text"
      >
        {m.studio_cast_refresh_error()}
        <button
          type="button"
          class="ml-2 font-semibold text-accent"
          onclick={() => void memberQuery.refetch()}>{m.common_retry()}</button
        >
      </div>
    {/if}

    <section
      class="space-y-4 rounded-2xl border border-border bg-surface p-5 md:p-7"
      aria-labelledby="cast-details-heading"
    >
      <header class="flex items-center justify-between gap-4">
        <div>
          <h2 id="cast-details-heading" class="font-display text-xl font-semibold text-text">
            {m.studio_cast_details()}
          </h2>
          <p class="mt-1 text-sm text-text-muted">{m.studio_cast_details_hint()}</p>
        </div>
        {#if !editing}
          <button
            type="button"
            class="min-h-11 rounded-lg border border-border px-4 text-sm font-semibold"
            disabled={memberGone}
            onclick={beginEdit}>{m.common_edit()}</button
          >
        {/if}
      </header>
      {#if editing}
        <CastMemberForm
          bind:value={formValue}
          serverFields={formFields}
          serverMessage={formMessage}
          disabled={saving || memberGone}
          submitLabel={saving ? m.studio_saving() : m.common_save()}
          onsubmit={saveMember}
        />
        {#if savedEarlier}<p role="status" class="text-sm text-warning">
            {m.studio_cast_saved_earlier()}
          </p>{/if}
        <button
          type="button"
          class="min-h-11 rounded-lg px-4 text-sm text-text-muted underline"
          disabled={saving}
          onclick={() => (editing = false)}>{m.common_cancel()}</button
        >
      {:else}
        <div class="space-y-4">
          <div>
            <h3 class="text-sm font-semibold text-text">{m.studio_cast_appearance_label()}</h3>
            <p class="mt-1 text-sm text-text-muted">{m.studio_cast_appearance_hint()}</p>
            <p class="mt-2 whitespace-pre-wrap text-sm text-text">
              {member.appearance || m.studio_cast_no_appearance()}
            </p>
          </div>
          <div>
            <h3 class="text-sm font-semibold text-text">{m.studio_cast_description_label()}</h3>
            <p class="mt-2 whitespace-pre-wrap text-sm text-text">
              {member.description || m.studio_cast_no_description()}
            </p>
          </div>
        </div>
      {/if}
    </section>

    <section class="space-y-4" aria-labelledby="cast-references-heading">
      <header class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="cast-references-heading" class="font-display text-xl font-semibold text-text">
            {m.studio_cast_references_heading()}
          </h2>
          <p class="mt-1 text-sm text-text-muted">
            {m.studio_cast_references_count({ count: String(member.references.length) })}
          </p>
        </div>
      </header>
      {#if reorderMessage}
        <div
          role="status"
          class="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-text"
        >
          {reorderMessage}
          {#if lastMove}
            <button type="button" class="ml-2 font-semibold text-accent" onclick={retryMove}
              >{m.common_try_again()}</button
            >
          {/if}
        </div>
      {/if}
      <CastReferenceGrid
        {member}
        {memberGone}
        busy={reorderMutation.isPending ||
          deleteReferenceMutation.isPending ||
          patchReferenceMutation.isPending}
        onadd={() => (sheetMode = { kind: 'add' })}
        onrename={openRename}
        onreplace={(reference) => (sheetMode = { kind: 'replace', reference })}
        onsetcover={(reference) => void moveReference({ referenceId: reference.id, move: 'cover' })}
        onmove={(reference, move) => void moveReference({ referenceId: reference.id, move })}
        onremove={(reference) => {
          removeReference = reference;
          removeReferenceError = '';
        }}
      />
      {#if member.references.length === 0}<p class="text-sm text-text-muted">
          {m.studio_cast_no_references()}
        </p>{/if}
    </section>

    <CastLooksSection {member} {memberGone} onrefresh={() => memberQuery.refetch()} />

    <section class="rounded-2xl border border-danger/30 bg-surface p-5 md:p-7">
      <h2 class="font-display text-lg font-semibold text-danger">
        {m.studio_cast_danger_heading()}
      </h2>
      <p class="mt-2 max-w-2xl text-sm leading-6 text-text-muted">{m.studio_cast_danger_hint()}</p>
      <button
        type="button"
        class="mt-5 min-h-11 rounded-xl border border-danger px-4 py-2.5 text-sm font-semibold text-danger hover:bg-danger/10"
        disabled={memberGone}
        onclick={() => {
          deleteOpen = true;
          deleteBlocked = false;
          deleteError = '';
        }}>{m.studio_cast_delete_button()}</button
      >
    </section>
  {/if}
</section>

{#if sheetMode && member}<AddReferenceSheet
    {member}
    mode={sheetMode}
    onclose={() => (sheetMode = null)}
  />{/if}

{#if renameReference}
  <EntityNameDialog
    title={m.studio_cast_reference_rename()}
    inputLabel={m.studio_cast_reference_label()}
    inputId="cast-reference-rename"
    bind:value={renameValue}
    maxLength={STUDIO_LIMITS.castReferenceLabel * 4}
    cancelLabel={m.common_cancel()}
    submitLabel={patchReferenceMutation.isPending ? m.studio_saving() : m.common_save()}
    isPending={patchReferenceMutation.isPending}
    error={renameError}
    submitDisabled={!normalizeText(renameValue) ||
      codePointLength(normalizeText(renameValue)) > STUDIO_LIMITS.castReferenceLabel}
    onsubmit={() => void saveRename()}
    oncancel={() => {
      renameSession.invalidate();
      renameReference = null;
    }}
  />
{/if}

{#if removeReference}
  <ConfirmDialog
    title={m.studio_cast_reference_remove()}
    message={m.studio_cast_reference_remove_confirm({ label: removeReference.label })}
    confirmLabel={m.studio_cast_reference_remove()}
    cancelLabel={m.common_cancel()}
    tone="danger"
    isPending={deleteReferenceMutation.isPending}
    error={removeReferenceError}
    onconfirm={() => void confirmRemoveReference()}
    oncancel={() => (removeReference = null)}
  >
    <p>{m.studio_cast_reference_stays_in_library()}</p>
    {#if usedLooks > 0}<p class="mt-2">
        {m.studio_cast_reference_removed_from_looks({ count: String(usedLooks) })}
      </p>{/if}
  </ConfirmDialog>
{/if}

{#if deleteOpen && member}
  <DeleteCastMemberDialog
    name={member.name}
    memberId={member.id}
    referenceCount={member.references.length}
    {artists}
    blockers={deleteBlockers}
    blocked={deleteBlocked}
    isPending={deleteMutation.isPending}
    error={deleteError}
    onconfirm={() => void removeMember()}
    oncancel={() => (deleteOpen = false)}
  />
{/if}
