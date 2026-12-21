<script lang="ts">
  import { createMutation as createSvelteMutation, useQueryClient } from '@tanstack/svelte-query';
  import { MoreHorizontal, Pencil, Trash2 } from '@lucide/svelte';
  import type { components } from '$lib/api/types';
  import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import LookSheet, { type LookSheetMode } from './LookSheet.svelte';
  import Media from '$lib/media/Media.svelte';
  import {
    applyLookRemoved,
    createCastLookMutationOptions,
    deleteCastLookMutationOptions,
    lookReferenceIdsInOrder,
    patchCastLookMutationOptions,
  } from '$lib/queries/studioCast';
  import { studioKeys } from '$lib/queries/studio';
  import { castLookError, isCastLookNotFound, isCastMemberNotFound } from '$lib/studio/castErrors';
  import { normalizeText } from '$lib/studio/normalize';
  import { codePointLength } from '$lib/studio/text';
  import { STUDIO_LIMITS } from '$lib/studio/limits';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { addToast } from '$lib/stores/toasts';
  import * as m from '$paraglide/messages';

  type CastMember = components['schemas']['CastMemberOut'];
  type CastLook = components['schemas']['CastLookOut'];
  type CastLookPatch = components['schemas']['CastLookPatch'];

  let {
    member,
    memberGone,
    onrefresh,
  }: {
    member: CastMember;
    memberGone: boolean;
    onrefresh: () => Promise<unknown>;
  } = $props();

  const qc = useQueryClient();
  const session = componentSession();
  const createMutation = createSvelteMutation(() => createCastLookMutationOptions(qc, member.id));
  const patchMutation = createSvelteMutation(() => patchCastLookMutationOptions(qc, member.id));
  const deleteMutation = createSvelteMutation(() => deleteCastLookMutationOptions(qc, member.id));
  let sheetMode = $state<LookSheetMode | null>(null);
  let formFields = $state<Partial<Record<'name' | 'references', string>>>({});
  let formMessage = $state('');
  let deleteLook = $state<CastLook | null>(null);
  let deleteError = $state('');

  const saving = $derived(
    createMutation.isPending || patchMutation.isPending || deleteMutation.isPending,
  );
  const newDisabled = $derived(
    memberGone || member.references.length === 0 || member.looks.length >= STUDIO_LIMITS.castLooks,
  );
  const newDisabledReason = $derived(
    member.references.length === 0
      ? m.studio_cast_look_add_reference_first()
      : member.looks.length >= STUDIO_LIMITS.castLooks
        ? m.studio_cast_looks_limit({ count: String(STUDIO_LIMITS.castLooks) })
        : '',
  );

  function cachedMember(): CastMember {
    return qc.getQueryData<CastMember>(studioKeys.castMember(member.id)) ?? member;
  }

  function openCreate(): void {
    if (newDisabled) return;
    formFields = {};
    formMessage = '';
    sheetMode = { kind: 'create' };
  }

  function openEdit(look: CastLook): void {
    if (memberGone) return;
    formFields = {};
    formMessage = '';
    sheetMode = { kind: 'edit', look };
  }

  function closeSheet(): void {
    if (saving) return;
    sheetMode = null;
  }

  function equalIdSets(left: readonly string[], right: readonly string[]): boolean {
    return left.length === right.length && left.every((id) => right.includes(id));
  }

  function mappedErrorText(mapped: ReturnType<typeof castLookError>): string {
    return mapped.message || Object.values(mapped.fields).join(' ');
  }

  async function saveLook(value: { name: string; referenceIds: string[] }): Promise<void> {
    const mode = sheetMode;
    if (!mode || saving) return;
    const current = cachedMember();
    const name = normalizeText(value.name);
    const referenceIds = lookReferenceIdsInOrder(current, value.referenceIds);
    if (!name || codePointLength(name) > STUDIO_LIMITS.castLookName || referenceIds.length === 0)
      return;
    formFields = {};
    formMessage = '';
    const requestSession = session.capture();

    if (mode.kind === 'edit') {
      const latest = current.looks.find((look) => look.id === mode.look.id);
      if (!latest) {
        sheetMode = null;
        addToast({ type: 'info', message: m.studio_cast_look_deleted_elsewhere() });
        return;
      }
      const patch: CastLookPatch = {};
      if (latest.name !== name) patch.name = name;
      if (!equalIdSets(latest.reference_ids, referenceIds)) patch.reference_ids = referenceIds;
      if (Object.keys(patch).length === 0) {
        sheetMode = null;
        return;
      }
      try {
        await patchMutation.mutateAsync({ lookId: latest.id, patch });
        if (!requestSession.active) {
          addToast({ type: 'success', message: m.studio_cast_look_saved() });
          return;
        }
        sheetMode = null;
        addToast({ type: 'success', message: m.studio_cast_look_saved() });
      } catch (error) {
        const mapped = castLookError(error);
        if (isCastMemberNotFound(error)) {
          if (requestSession.active) void onrefresh();
          else addToast({ type: 'error', message: m.studio_cast_look_save_error() });
          return;
        }
        if (isCastLookNotFound(error)) {
          qc.setQueryData<CastMember>(studioKeys.castMember(member.id), (cached) =>
            cached ? applyLookRemoved(cached, latest.id) : cached,
          );
          if (requestSession.active) sheetMode = null;
          addToast({ type: 'info', message: m.studio_cast_look_deleted_elsewhere() });
          return;
        }
        if (!requestSession.active) {
          const text = mappedErrorText(mapped);
          if (text) addToast({ type: 'error', message: text });
          return;
        }
        if (mapped.refetchMember) void onrefresh();
        formFields = mapped.fields;
        formMessage = mapped.message;
      }
      return;
    }

    try {
      await createMutation.mutateAsync({ name, reference_ids: referenceIds });
      if (!requestSession.active) {
        addToast({ type: 'success', message: m.studio_cast_look_created() });
        return;
      }
      sheetMode = null;
      addToast({ type: 'success', message: m.studio_cast_look_created() });
    } catch (error) {
      const mapped = castLookError(error);
      if (isCastMemberNotFound(error)) {
        if (requestSession.active) void onrefresh();
        else addToast({ type: 'error', message: m.studio_cast_look_save_error() });
        return;
      }
      if (!requestSession.active) {
        const text = mappedErrorText(mapped);
        if (text) addToast({ type: 'error', message: text });
        return;
      }
      if (mapped.refetchMember) void onrefresh();
      formFields = mapped.fields;
      formMessage = mapped.message;
    }
  }

  async function confirmDelete(): Promise<void> {
    const target = deleteLook;
    if (!target || deleteMutation.isPending) return;
    const requestSession = session.capture();
    deleteError = '';
    try {
      await deleteMutation.mutateAsync(target.id);
      if (!requestSession.active) {
        addToast({ type: 'success', message: m.studio_cast_look_deleted() });
        return;
      }
      deleteLook = null;
      addToast({ type: 'success', message: m.studio_cast_look_deleted() });
    } catch (error) {
      if (isCastMemberNotFound(error)) {
        if (requestSession.active) void onrefresh();
        else addToast({ type: 'error', message: m.studio_cast_look_save_error() });
        return;
      }
      if (isCastLookNotFound(error)) {
        if (requestSession.active) deleteLook = null;
        addToast({ type: 'info', message: m.studio_cast_look_deleted_elsewhere() });
        return;
      }
      const mapped = castLookError(error);
      if (!requestSession.active) {
        const text = mappedErrorText(mapped);
        if (text) addToast({ type: 'error', message: text });
        return;
      }
      if (mapped.refetchMember) void onrefresh();
      deleteError = mapped.message || m.studio_cast_look_save_error();
    }
  }

  function openDelete(look: CastLook): void {
    if (memberGone || deleteMutation.isPending) return;
    deleteError = '';
    deleteLook = look;
  }

  function lookReferences(look: CastLook) {
    const byId = new Set(look.reference_ids);
    return [...member.references]
      .sort((a, b) => a.position - b.position)
      .filter((reference) => byId.has(reference.id));
  }
</script>

<section class="space-y-4" aria-labelledby="cast-looks-heading">
  <header class="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h2 id="cast-looks-heading" class="font-display text-xl font-semibold text-text">
        {m.studio_cast_looks_heading()}
      </h2>
      <p class="mt-1 text-sm text-text-muted">
        {m.studio_cast_looks_count({ count: String(member.looks.length) })}
      </p>
    </div>
    <button
      type="button"
      class="min-h-11 rounded-xl bg-accent px-4 text-sm font-semibold text-bg disabled:cursor-not-allowed disabled:opacity-50"
      disabled={newDisabled}
      aria-describedby={newDisabledReason ? 'cast-look-new-hint' : undefined}
      onclick={openCreate}>{m.studio_cast_new_look()}</button
    >
  </header>
  {#if newDisabledReason}
    <p id="cast-look-new-hint" class="text-sm text-text-muted">{newDisabledReason}</p>
  {/if}
  <p class="text-sm text-text-muted">{m.studio_cast_looks_description()}</p>

  {#if member.looks.length === 0}
    <p class="rounded-xl border border-dashed border-border p-4 text-sm text-text-muted">
      {m.studio_cast_no_looks()}
    </p>
  {:else}
    <ul class="space-y-3">
      {#each member.looks as look (look.id)}
        {@const references = lookReferences(look)}
        <li>
          <article
            class="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface p-3 sm:p-4"
          >
            <div class="flex min-w-0 flex-1 items-center gap-3">
              <div class="flex shrink-0 items-center -space-x-2">
                {#each references.slice(0, 4) as reference (reference.id)}
                  <Media
                    media={reference.media}
                    alt=""
                    sizes="2.5rem"
                    class="h-10 w-10 rounded-full border-2 border-surface object-cover"
                  />
                {/each}
                {#if references.length > 4}
                  <span
                    class="grid h-10 min-w-10 place-items-center rounded-full border-2 border-surface bg-surface-hover px-1 text-xs font-semibold text-text"
                  >
                    {m.studio_cast_look_extra_count({ count: String(references.length - 4) })}
                  </span>
                {/if}
              </div>
              <div class="min-w-0 flex-1">
                <h3 class="truncate font-semibold text-text">{look.name}</h3>
                <p class="text-sm text-text-muted">
                  {m.studio_cast_look_references_count({
                    count: String(look.reference_ids.length),
                  })}
                </p>
              </div>
            </div>
            {#if look.reference_ids.length === 0}
              <div
                class="w-full rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-text sm:order-2"
              >
                <span
                  class="inline-flex rounded-full bg-warning/15 px-2 py-0.5 text-xs font-semibold"
                >
                  {m.studio_cast_look_empty()}
                </span>
                <p class="mt-1">{m.studio_cast_look_empty_note()}</p>
              </div>
            {/if}
            <ContextMenu
              items={[
                {
                  label: m.studio_cast_look_edit(),
                  icon: Pencil,
                  onclick: () => openEdit(look),
                  disabled: memberGone,
                },
                {
                  label: m.studio_cast_look_delete(),
                  icon: Trash2,
                  variant: 'danger',
                  onclick: () => openDelete(look),
                  disabled: memberGone,
                },
              ]}
            >
              {#snippet children(menu)}
                <button
                  type="button"
                  class="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-surface-hover disabled:opacity-50"
                  aria-label={m.studio_cast_look_actions({ name: look.name })}
                  aria-haspopup="menu"
                  aria-expanded={menu.expanded}
                  disabled={memberGone}
                  onclick={menu.toggle}><MoreHorizontal size={18} aria-hidden="true" /></button
                >
              {/snippet}
            </ContextMenu>
          </article>
        </li>
      {/each}
    </ul>
  {/if}
</section>

{#if sheetMode}
  {#key sheetMode.kind === 'edit' ? sheetMode.look.id : 'new'}
    <LookSheet
      {member}
      mode={sheetMode}
      isPending={saving}
      serverFields={formFields}
      serverMessage={formMessage}
      onclose={closeSheet}
      onsave={saveLook}
    />
  {/key}
{/if}

{#if deleteLook}
  <ConfirmDialog
    title={m.studio_cast_look_delete()}
    message={m.studio_cast_look_delete_confirm({ name: deleteLook.name })}
    confirmLabel={m.studio_cast_look_delete()}
    cancelLabel={m.common_cancel()}
    tone="danger"
    isPending={deleteMutation.isPending}
    error={deleteError}
    onconfirm={() => void confirmDelete()}
    oncancel={() => {
      if (!deleteMutation.isPending) deleteLook = null;
    }}
  />
{/if}
