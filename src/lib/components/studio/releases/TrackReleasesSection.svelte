<script lang="ts">
  import {
    createInfiniteQuery,
    createMutation,
    createQuery,
    useQueryClient,
  } from '@tanstack/svelte-query';
  import type { components } from '$lib/api/types';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import ReleaseRow from '$lib/components/studio/releases/ReleaseRow.svelte';
  import ReleaseSheet from '$lib/components/studio/releases/ReleaseSheet.svelte';
  import {
    deleteReleaseMutationOptions,
    trackReleasesQueryOptions,
    type TrackRelease,
  } from '$lib/queries/studioReleases';
  import { trackAudioInfiniteQueryOptions } from '$lib/queries/studioTrackAudio';
  import { STUDIO_LIMITS } from '$lib/studio/limits';
  import { releaseError, studioError } from '$lib/studio/formErrors';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { addToast } from '$lib/stores/toasts';
  import * as m from '$paraglide/messages';

  type TrackDetail = components['schemas']['TrackDetail'];

  let { trackId, track }: { trackId: string; track: TrackDetail } = $props();
  const qc = useQueryClient();
  const releasesQuery = createQuery(() => trackReleasesQueryOptions(trackId));
  const audioQuery = createInfiniteQuery(() => trackAudioInfiniteQueryOptions(trackId));
  const deleteMutation = createMutation(() => deleteReleaseMutationOptions(qc, trackId));
  const pageSession = componentSession();
  const sectionHeadingId = $props.id();
  let sheetOpen = $state(false);
  let sheetIdentity = $state('new');
  let editingRelease = $state<TrackRelease | null>(null);
  let deleteTarget = $state<TrackRelease | null>(null);
  let items = $derived(releasesQuery.data?.items ?? []);
  let audioVersions = $derived(audioQuery.data?.pages.flatMap((page) => page.items) ?? []);
  let atLimit = $derived(items.length >= STUDIO_LIMITS.releasesPerTrack);

  function openNew(): void {
    editingRelease = null;
    sheetIdentity = 'new';
    sheetOpen = true;
  }

  function openEdit(release: TrackRelease): void {
    editingRelease = release;
    sheetIdentity = release.id;
    sheetOpen = true;
  }

  async function confirmDelete(): Promise<void> {
    if (!deleteTarget || deleteMutation.isPending) return;
    const target = deleteTarget;
    const session = pageSession.capture();
    try {
      await deleteMutation.mutateAsync({ id: target.id });
      if (!session.active) return;
      deleteTarget = null;
      addToast({ type: 'success', message: m.studio_track_release_deleted() });
    } catch (error) {
      if (!session.active) return;
      const code = studioError(error)?.error;
      if (code === 'release_not_found' || code === 'not_found') {
        deleteTarget = null;
        void releasesQuery.refetch();
      }
      const mapped = releaseError(error);
      if (mapped.message) addToast({ type: 'error', message: mapped.message });
    }
  }
</script>

<section class="mt-8 space-y-4" aria-labelledby={sectionHeadingId}>
  <header class="flex flex-wrap items-start justify-between gap-3">
    <h2 id={sectionHeadingId} class="font-display text-xl font-semibold text-text">
      {m.studio_track_release_title()}
    </h2>
    <div class="flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={atLimit}
        title={atLimit ? m.studio_track_release_limit_hint() : undefined}
        onclick={openNew}
        class="min-h-11 rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-bg disabled:cursor-not-allowed disabled:opacity-45"
      >
        {m.studio_track_release_add()}
      </button>
      {#if atLimit}
        <span class="max-w-64 text-right text-xs text-warning"
          >{m.studio_track_release_limit_hint()}</span
        >
      {/if}
    </div>
  </header>

  {#if releasesQuery.isRefetchError && releasesQuery.data}
    <div
      class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning"
      role="status"
    >
      <span>{m.studio_track_release_load_error()}</span>
      <button
        type="button"
        class="min-h-11 font-semibold underline"
        onclick={() => void releasesQuery.refetch()}>{m.common_retry()}</button
      >
    </div>
  {/if}

  {#if releasesQuery.isLoading && !releasesQuery.data}
    <ul class="divide-y divide-border rounded-2xl border border-border" aria-busy="true">
      {#each [1, 2] as placeholder (placeholder)}
        <li class="flex animate-pulse items-center gap-3 p-4" aria-hidden="true">
          <span class="h-9 w-9 rounded-xl bg-surface-hover"></span>
          <span class="h-4 w-2/3 rounded bg-surface-hover"></span>
        </li>
      {/each}
    </ul>
  {:else if releasesQuery.isLoadingError && !releasesQuery.data}
    <div class="rounded-2xl border border-danger/30 bg-danger/5 p-4 text-sm" role="alert">
      <p>{m.studio_track_release_load_error()}</p>
      <button
        type="button"
        class="mt-2 min-h-11 font-semibold underline"
        onclick={() => void releasesQuery.refetch()}>{m.common_retry()}</button
      >
    </div>
  {:else if items.length === 0}
    <p
      class="rounded-2xl border border-dashed border-border bg-surface/40 px-4 py-6 text-sm text-text-muted"
    >
      {m.studio_track_release_empty()}
    </p>
  {:else}
    <ul class="divide-y divide-border rounded-2xl border border-border" aria-busy="false">
      {#each items as release (release.id)}
        <ReleaseRow {release} onedit={openEdit} ondelete={(target) => (deleteTarget = target)} />
      {/each}
    </ul>
  {/if}
</section>

{#if sheetOpen}
  {#key sheetIdentity}
    <ReleaseSheet
      {trackId}
      {track}
      {audioVersions}
      release={editingRelease}
      onclose={() => (sheetOpen = false)}
    />
  {/key}
{/if}

{#if deleteTarget}
  <ConfirmDialog
    title={m.studio_track_release_delete_title()}
    message={m.studio_track_release_delete_confirm()}
    confirmLabel={m.common_delete()}
    cancelLabel={m.common_cancel()}
    tone="danger"
    isPending={deleteMutation.isPending}
    onconfirm={() => void confirmDelete()}
    oncancel={() => (deleteTarget = null)}
  />
{/if}
