<script lang="ts">
  import { tick } from 'svelte';
  import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
  import type { components } from '$lib/api/types';
  import { studioKeys, updateArtistMutationOptions } from '$lib/queries/studio';
  import { castMemberQueryOptions } from '$lib/queries/studioCast';
  import { castCover } from '$lib/studio/cast/castCover';
  import { castMember, castNew } from '$lib/studio/paths';
  import { isCastMemberNotFound, performerLinkError } from '$lib/studio/castErrors';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { addToast } from '$lib/stores/toasts';
  import Media from '$lib/media/Media.svelte';
  import PerformerPickerSheet from './PerformerPickerSheet.svelte';
  import * as m from '$paraglide/messages';

  type Artist = components['schemas']['ArtistOut'];
  type CastMemberSummary = components['schemas']['CastMemberSummary'];
  let { artist }: { artist: Artist } = $props();
  const qc = useQueryClient();
  const session = componentSession();
  const updateMutation = createMutation(() => updateArtistMutationOptions(qc, artist.id));
  const memberQuery = createQuery(() => ({
    ...castMemberQueryOptions(artist.performer_cast_member_id ?? ''),
    enabled: !!artist.performer_cast_member_id,
  }));
  let pickerOpen = $state(false);
  let message = $state('');
  let pickerError = $state('');
  let pickerButton: HTMLButtonElement | undefined = $state();
  let busy = $derived(updateMutation.isPending);
  let performerCover = $derived(memberQuery.data ? castCover(memberQuery.data) : null);
  let unavailable = $derived(
    !!artist.performer_cast_member_id && isCastMemberNotFound(memberQuery.error),
  );

  function clearPickerError(): void {
    pickerOpen = false;
    pickerError = '';
  }

  async function savePerformer(id: string | null, shouldClosePicker = false): Promise<void> {
    if (busy || id === artist.performer_cast_member_id) {
      if (shouldClosePicker && !busy) clearPickerError();
      return;
    }
    message = '';
    pickerError = '';
    const sessionSnapshot = session.capture();
    try {
      await updateMutation.mutateAsync({ performer_cast_member_id: id });
      if (!sessionSnapshot.active) {
        addToast({
          type: 'success',
          message: id ? m.studio_cast_performer_linked() : m.studio_cast_performer_unlinked(),
        });
        return;
      }
      clearPickerError();
      await tick();
      pickerButton?.focus();
      addToast({
        type: 'success',
        message: id ? m.studio_cast_performer_linked() : m.studio_cast_performer_unlinked(),
      });
    } catch (error) {
      const errorMessage = performerLinkError(error);
      if (!sessionSnapshot.active) {
        if (errorMessage) addToast({ type: 'error', message: errorMessage });
        return;
      }
      if (isCastMemberNotFound(error)) {
        void qc.invalidateQueries({ queryKey: studioKeys.cast() });
      }
      if (pickerOpen) {
        pickerError = errorMessage;
        message = '';
      } else {
        message = errorMessage;
      }
    }
  }

  function selectMember(member: CastMemberSummary): void {
    if (member.id === artist.performer_cast_member_id || busy) return;
    void savePerformer(member.id, true);
  }
</script>

<section
  class="space-y-4 rounded-2xl border border-border bg-surface p-5 md:p-7"
  aria-labelledby="artist-performer-heading"
>
  <header class="space-y-1">
    <h2 id="artist-performer-heading" class="font-display text-xl font-semibold text-text">
      {m.studio_cast_performer_section_title()}
    </h2>
    <p class="text-sm text-text-muted">{m.studio_cast_performer_hint()}</p>
  </header>

  {#if !artist.performer_cast_member_id}
    <div class="flex flex-wrap items-center gap-3">
      <p class="min-w-0 flex-1 text-sm text-text-muted">{m.studio_cast_no_performer()}</p>
      <button
        bind:this={pickerButton}
        type="button"
        class="min-h-11 rounded-lg bg-accent px-4 text-sm font-semibold text-bg disabled:opacity-50"
        disabled={busy}
        aria-expanded={pickerOpen}
        onclick={() => (pickerOpen = true)}>{m.studio_cast_choose_member()}</button
      >
      <a
        href={castNew(artist.id)}
        class="inline-flex min-h-11 items-center rounded-lg border border-border px-4 text-sm font-semibold"
        >{m.studio_cast_create_for_artist()}</a
      >
    </div>
  {:else if unavailable}
    <div class="flex flex-wrap items-center gap-3">
      <p class="min-w-0 flex-1 text-sm text-warning">{m.studio_cast_performer_member_missing()}</p>
      <button
        bind:this={pickerButton}
        type="button"
        class="min-h-11 rounded-lg bg-accent px-4 text-sm font-semibold text-bg disabled:opacity-50"
        disabled={busy}
        aria-expanded={pickerOpen}
        onclick={() => (pickerOpen = true)}>{m.studio_cast_choose_another()}</button
      >
      <button
        type="button"
        class="min-h-11 rounded-lg px-3 text-sm text-text-muted underline disabled:opacity-50"
        disabled={busy}
        onclick={() => void savePerformer(null)}>{m.studio_cast_unlink()}</button
      >
    </div>
  {:else if memberQuery.isPending}
    <p role="status" class="text-sm text-text-muted">{m.common_loading()}</p>
  {:else if memberQuery.isLoadingError}
    <div role="status" class="space-y-2 text-sm">
      <p class="text-warning">{m.studio_cast_performer_member_load_error()}</p>
      <button
        type="button"
        class="font-semibold text-accent"
        onclick={() => void memberQuery.refetch()}>{m.common_retry()}</button
      >
    </div>
  {:else if memberQuery.data}
    <div class="flex flex-wrap items-center gap-3">
      {#if performerCover}
        <Media
          media={performerCover}
          alt=""
          sizes="3rem"
          class="h-12 w-12 rounded-lg object-cover"
        />
      {:else}
        <span
          aria-hidden="true"
          class="grid h-12 w-12 place-items-center rounded-lg bg-accent-glow text-sm font-bold text-accent"
          >{Array.from(memberQuery.data.name)[0] ?? ''}</span
        >
      {/if}
      <div class="min-w-0 flex-1">
        <p class="truncate font-semibold text-text">{memberQuery.data.name}</p>
        <p class="text-xs text-text-muted">
          {m.studio_cast_references_count({ count: String(memberQuery.data.references.length) })}
        </p>
      </div>
      <a
        class="inline-flex min-h-11 items-center rounded-lg border border-border px-3 text-sm font-semibold"
        href={castMember(memberQuery.data.id)}>{m.studio_cast_open_member()}</a
      >
      <button
        bind:this={pickerButton}
        type="button"
        class="min-h-11 rounded-lg border border-border px-3 text-sm font-semibold disabled:opacity-50"
        disabled={busy}
        aria-expanded={pickerOpen}
        onclick={() => (pickerOpen = true)}>{m.studio_cast_change()}</button
      >
      <button
        type="button"
        class="min-h-11 rounded-lg px-3 text-sm text-text-muted underline disabled:opacity-50"
        disabled={busy}
        onclick={() => void savePerformer(null)}>{m.studio_cast_unlink()}</button
      >
    </div>
  {/if}
  {#if message}<p role="alert" class="text-sm text-danger">{message}</p>{/if}
</section>

{#if pickerOpen}
  <PerformerPickerSheet
    selectedId={artist.performer_cast_member_id}
    artistId={artist.id}
    {busy}
    error={pickerError}
    onselect={selectMember}
    onclose={clearPickerError}
  />
{/if}
