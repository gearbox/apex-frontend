<script lang="ts">
  import {
    createInfiniteQuery,
    createMutation,
    createQuery,
    useQueryClient,
  } from '@tanstack/svelte-query';
  import { AudioLines, MoreHorizontal, ExternalLink } from '@lucide/svelte';
  import { fetchSunoTimingMutationOptions, type SunoState } from '$lib/queries/sunoLink';
  import { sunoErrorMessage } from '$lib/integrations/sunoErrors';
  import { tick, untrack } from 'svelte';
  import { goto } from '$app/navigation';
  import type { components } from '$lib/api/types';
  import AudioPlayer from '$lib/components/media/AudioPlayer.svelte';
  import ConfirmDeleteModal from '$lib/components/shared/ConfirmDeleteModal.svelte';
  import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
  import EntityNameDialog from '$lib/components/shared/EntityNameDialog.svelte';
  import {
    trackAudioInfiniteQueryOptions,
    patchAudioMutationOptions,
    deleteAudioMutationOptions,
    setCurrentAudioMutationOptions,
    type TrackAudio,
  } from '$lib/queries/studioTrackAudio';
  import { trackReleasesQueryOptions } from '$lib/queries/studioReleases';
  import { addToast } from '$lib/stores/toasts';
  import { AUDIO_LABEL_MAX, audioLabelIssue, normalizeAudioLabel } from '$lib/studio/audioLabel';
  import {
    audioActionError,
    issueMessage,
    studioError,
    validationIssues,
    type StudioValidationIssue,
  } from '$lib/studio/formErrors';
  import { formatCountdown, formatRelativeDate } from '$lib/utils/format';
  import { studioTrackTimeline } from '$lib/studio/paths';
  import * as m from '$paraglide/messages';

  type TrackDetail = components['schemas']['TrackDetail'];

  let {
    projectId,
    trackId,
    track,
    onadd,
    addedAudioId = null,
    sunoState = 'off',
  }: {
    projectId: string;
    trackId: string;
    track: TrackDetail;
    onadd: () => void;
    addedAudioId?: string | null;
    sunoState?: SunoState;
  } = $props();

  const qc = useQueryClient();
  const audioQuery = createInfiniteQuery(() => trackAudioInfiniteQueryOptions(trackId));
  const releasesQuery = createQuery(() => trackReleasesQueryOptions(trackId));
  const timingMutation = createMutation(() => fetchSunoTimingMutationOptions(qc, trackId));
  const patchMutation = createMutation(() => patchAudioMutationOptions(qc, trackId));
  const deleteMutation = createMutation(() => deleteAudioMutationOptions(qc, trackId));
  const currentMutation = createMutation(() =>
    setCurrentAudioMutationOptions(qc, projectId, trackId),
  );

  const rows = $derived((audioQuery.data?.pages ?? []).flatMap((page) => page.items));
  const count = $derived(rows.length);
  const releasedAudioIds = $derived(
    new Set(
      (releasesQuery.data?.items ?? []).flatMap((release) =>
        release.audio ? [release.audio.id] : [],
      ),
    ),
  );
  const atLimit = $derived(count >= 20);
  let expanded = $state(untrack(() => track.current_audio == null));
  let renameTarget = $state<TrackAudio | null>(null);
  let renameValue = $state('');
  let renameServerIssues = $state<StudioValidationIssue[]>([]);
  let renameServerIssueValue = $state<string | null>(null);
  let deleteTarget = $state<TrackAudio | null>(null);
  let highlightedId = $state<string | null>(null);
  let lastHandledAddedId: string | null = null;
  let highlightTimer: ReturnType<typeof setTimeout> | undefined;
  const renameClientIssue = $derived(audioLabelIssue(renameValue));
  const renameError = $derived(
    renameClientIssue
      ? issueMessage(renameClientIssue)
      : renameServerIssues.map(issueMessage).join(' '),
  );

  $effect(() => {
    const value = renameValue;
    if (renameServerIssues.length > 0 && renameServerIssueValue !== value) {
      renameServerIssues = [];
      renameServerIssueValue = null;
    }
  });

  function originLabel(audio: TrackAudio): string {
    return audio.origin === 'suno' ? m.studio_audio_origin_suno() : m.studio_audio_origin_upload();
  }

  function showActionError(error: unknown) {
    const message = audioActionError(error);
    if (message) addToast({ type: 'error', message });
  }

  async function makeCurrent(audio: TrackAudio) {
    try {
      await currentMutation.mutateAsync(audio.id);
    } catch (error) {
      showActionError(error);
    }
  }

  function startRename(audio: TrackAudio) {
    renameTarget = audio;
    renameValue = audio.label ?? '';
    renameServerIssues = [];
    renameServerIssueValue = null;
  }

  function closeRename() {
    renameTarget = null;
    renameServerIssues = [];
    renameServerIssueValue = null;
  }

  async function saveRename() {
    if (!renameTarget || renameClientIssue) return;
    try {
      await patchMutation.mutateAsync({
        id: renameTarget.id,
        patch: { label: normalizeAudioLabel(renameValue) },
      });
      closeRename();
    } catch (error) {
      if (studioError(error)?.error === 'document_invalid') {
        renameServerIssues = validationIssues(error);
        renameServerIssueValue = renameValue;
      } else {
        showActionError(error);
      }
    }
  }

  async function linkToCurrentSong(audio: TrackAudio) {
    if (!track.current_plan || audio.timeline_count > 0) return;
    try {
      await patchMutation.mutateAsync({
        id: audio.id,
        patch: {
          plan_version_id: track.current_plan.id,
          lyrics_version_id: track.current_lyrics?.id ?? null,
        },
      });
    } catch (error) {
      showActionError(error);
    }
  }

  async function unlinkSong(audio: TrackAudio) {
    if (audio.timeline_count > 0) return;
    try {
      await patchMutation.mutateAsync({
        id: audio.id,
        patch: { plan_version_id: null, lyrics_version_id: null },
      });
    } catch (error) {
      showActionError(error);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync({ id: deleteTarget.id });
      addToast({ type: 'success', message: m.library_delete_success() });
      deleteTarget = null;
    } catch (error) {
      showActionError(error);
    }
  }

  function deleteMessage(audio: TrackAudio): string {
    return [
      m.studio_audio_delete_confirm({ number: String(audio.version_number) }),
      ...(audio.timeline_count > 0
        ? [m.studio_audio_delete_timelines({ count: String(audio.timeline_count) })]
        : []),
      m.studio_audio_delete_file_note(),
    ].join(' ');
  }

  async function fetchTiming(audio: TrackAudio) {
    try {
      const result = await timingMutation.mutateAsync(audio.id);
      const counts = result.timing_counts;
      addToast({
        type: 'success',
        message: `${m.studio_audio_timing_saved()} ${m.suno_timing_complete({ timed: String(counts.lines_timed), total: String(counts.lines_timed + counts.lines_untimed) })}`,
      });
    } catch (error) {
      const message = sunoErrorMessage(error);
      if (message) addToast({ type: 'error', message });
    }
  }

  function menuItems(audio: TrackAudio) {
    return [
      ...(audio.timeline_count > 0
        ? [
            {
              label: m.studio_timeline_title(),
              onclick: () => goto(studioTrackTimeline(projectId, trackId, audio.id)),
            },
          ]
        : []),
      ...(audio.origin === 'suno' &&
      audio.lyrics_version_id !== null &&
      audio.timeline_count === 0 &&
      sunoState !== 'off'
        ? [
            {
              label: m.studio_audio_fetch_timing(),
              onclick: () => void fetchTiming(audio),
              pending: timingMutation.isPending && timingMutation.variables === audio.id,
            },
          ]
        : []),
      ...(!audio.is_current
        ? [
            {
              label: m.studio_audio_make_current(),
              onclick: () => void makeCurrent(audio),
              pending: currentMutation.isPending && currentMutation.variables === audio.id,
            },
          ]
        : []),
      {
        label: m.studio_audio_rename(),
        onclick: () => startRename(audio),
        pending: patchMutation.isPending && patchMutation.variables?.id === audio.id,
      },
      ...(track.current_plan &&
      (audio.plan_version_id !== track.current_plan.id ||
        audio.lyrics_version_id !== (track.current_lyrics?.id ?? null))
        ? [
            {
              label: m.studio_audio_link_current(),
              disabled: audio.timeline_count > 0,
              hint: audio.timeline_count > 0 ? m.studio_audio_links_frozen() : undefined,
              onclick: () => void linkToCurrentSong(audio),
              pending: patchMutation.isPending && patchMutation.variables?.id === audio.id,
            },
          ]
        : []),
      ...(audio.plan_version_id !== null || audio.lyrics_version_id !== null
        ? [
            {
              label: m.studio_audio_unlink(),
              disabled: audio.timeline_count > 0,
              hint: audio.timeline_count > 0 ? m.studio_audio_links_frozen() : undefined,
              onclick: () => void unlinkSong(audio),
              pending: patchMutation.isPending && patchMutation.variables?.id === audio.id,
            },
          ]
        : []),
      {
        label: m.studio_audio_delete(),
        variant: 'danger' as const,
        disabled: audio.is_current,
        hint: audio.is_current ? m.studio_audio_delete_current() : undefined,
        onclick: () => {
          deleteTarget = audio;
        },
        pending: deleteMutation.isPending && deleteMutation.variables?.id === audio.id,
      },
    ];
  }

  $effect(() => {
    const id = addedAudioId;
    if (!id || id === lastHandledAddedId || !rows.some((audio) => audio.id === id)) return;
    lastHandledAddedId = id;
    highlightedId = id;
    void tick().then(() => {
      const row = document.getElementById(`track-audio-row-${id}`);
      row?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      row?.querySelector<HTMLElement>('[data-audio-menu]')?.focus();
    });
    if (highlightTimer) clearTimeout(highlightTimer);
    highlightTimer = setTimeout(() => (highlightedId = null), 2000);
    return () => {
      if (highlightTimer) clearTimeout(highlightTimer);
    };
  });
</script>

<section class="mt-8 space-y-4" aria-labelledby="track-audio-heading">
  <header class="flex flex-wrap items-start justify-between gap-3">
    <div>
      <div class="flex flex-wrap items-baseline gap-3">
        <h2 id="track-audio-heading" class="font-display text-xl font-semibold text-text">
          {m.studio_audio_title()}
        </h2>
        <span class="text-xs tabular-nums text-text-muted"
          >{m.studio_audio_count({ count, limit: 20 })}</span
        >
      </div>
    </div>
    <div class="flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={atLimit}
        title={atLimit ? m.studio_audio_limit() : undefined}
        onclick={onadd}
        class="rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-bg disabled:cursor-not-allowed disabled:opacity-45"
      >
        {m.studio_audio_add()}
      </button>
      {#if atLimit}<span class="max-w-64 text-right text-xs text-warning"
          >{m.studio_audio_limit()}</span
        >{/if}
    </div>
  </header>

  {#if audioQuery.isRefetchError && audioQuery.data}
    <div
      class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning"
      role="status"
    >
      <span>{m.studio_audio_load_error()}</span>
      <button
        type="button"
        class="font-semibold underline"
        onclick={() => void audioQuery.refetch()}>{m.common_retry()}</button
      >
    </div>
  {/if}

  {#if track.current_audio}
    <article class="space-y-3 rounded-2xl border border-border bg-surface p-4">
      <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <span class="font-semibold text-text"
          >{m.studio_audio_version_short({
            number: String(track.current_audio.version_number),
          })}</span
        >
        {#if track.current_audio.label}<span class="text-text-muted"
            >{track.current_audio.label}</span
          >{/if}
        <span class="rounded-full bg-accent/15 px-2 py-0.5 text-xs text-accent"
          >{m.studio_audio_current()}</span
        >
        <span class="rounded-full border border-border px-2 py-0.5 text-xs text-text-muted"
          >{originLabel(track.current_audio)}</span
        >
        {#if releasedAudioIds.has(track.current_audio.id)}<span
            class="rounded-full border border-accent/40 bg-accent/10 px-2 py-0.5 text-xs text-accent"
            >{m.studio_track_release_released_chip()}</span
          >{/if}
        {#if track.current_audio.timeline_count > 0 && track.current_audio.current_timeline_id === null}<a
            class="text-xs font-semibold text-warning underline"
            href={studioTrackTimeline(projectId, trackId, track.current_audio.id)}
            >{m.studio_timeline_review_timing()}</a
          >{:else if track.current_audio.current_timeline_id !== null}<span
            class="text-xs text-accent"
            >{track.current_audio.timeline_complete
              ? m.studio_audio_timed()
              : m.studio_audio_partly_timed()}</span
          >{/if}
        {#if track.current_audio.origin === 'suno' && track.current_audio.external}<a
            href={`https://suno.com/song/${encodeURIComponent(track.current_audio.external.ref)}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${m.studio_audio_open_in_suno()} v${track.current_audio.version_number}`}
            class="inline-flex items-center gap-1 text-xs text-accent"
            >{m.studio_audio_open_in_suno()} <ExternalLink size={13} aria-hidden="true" /></a
          >{/if}
        <span class="ml-auto font-mono text-xs tabular-nums text-text-muted"
          >{formatCountdown(track.current_audio.duration_ms)}</span
        >
      </div>
      <AudioPlayer
        media={track.current_audio.asset}
        variant="full"
        label={track.current_audio.label ?? undefined}
      />
    </article>
  {:else}
    <div
      class="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-surface/40 px-4 py-6 text-center"
    >
      <AudioLines size={28} class="text-text-muted" aria-hidden="true" />
      <p class="text-sm text-text-muted">{m.studio_audio_empty()}</p>
      <button
        type="button"
        disabled={atLimit}
        onclick={onadd}
        class="rounded-lg border border-border px-3 py-2 text-sm font-semibold text-text disabled:opacity-45"
      >
        {m.studio_audio_add()}
      </button>
    </div>
  {/if}

  <div class="rounded-xl border border-border">
    <button
      type="button"
      class="flex w-full items-center justify-between gap-3 rounded-t-xl bg-surface px-4 py-3 text-left text-sm font-semibold text-text"
      aria-expanded={expanded}
      onclick={() => (expanded = !expanded)}
    >
      <span>{m.studio_audio_all_versions({ count })}</span>
      <MoreHorizontal size={16} class="text-text-muted" aria-hidden="true" />
    </button>
    {#if expanded}
      {#if audioQuery.isLoading}
        <p class="rounded-b-xl px-4 py-4 text-sm text-text-muted" role="status">
          {m.common_loading()}
        </p>
      {:else if audioQuery.isLoadingError}
        <div class="rounded-b-xl p-4 text-sm text-danger" role="alert">
          <p>{m.studio_audio_load_error()}</p>
          <button type="button" class="mt-2 underline" onclick={() => void audioQuery.refetch()}
            >{m.common_retry()}</button
          >
        </div>
      {:else if rows.length === 0}
        <p class="rounded-b-xl border-t border-border px-4 py-4 text-sm text-text-muted">
          {m.studio_audio_empty()}
        </p>
      {:else}
        <ul class="divide-y divide-border">
          {#each rows as audio (audio.id)}
            <li
              id={`track-audio-row-${audio.id}`}
              class="last:rounded-b-xl space-y-3 p-4 transition-colors motion-safe:duration-300 {highlightedId ===
              audio.id
                ? 'bg-accent/10'
                : ''}"
            >
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-sm font-semibold text-text"
                  >{m.studio_audio_version_short({ number: String(audio.version_number) })}</span
                >
                {#if audio.label}<span class="max-w-48 truncate text-sm text-text-muted"
                    >{audio.label}</span
                  >{/if}
                {#if audio.is_current}<span
                    class="rounded-full bg-accent/15 px-2 py-0.5 text-xs text-accent"
                    >{m.studio_audio_current()}</span
                  >{/if}
                <span class="rounded-full border border-border px-2 py-0.5 text-xs text-text-muted"
                  >{originLabel(audio)}</span
                >
                {#if releasedAudioIds.has(audio.id)}<span
                    class="rounded-full border border-accent/40 bg-accent/10 px-2 py-0.5 text-xs text-accent"
                    >{m.studio_track_release_released_chip()}</span
                  >{/if}
                {#if audio.timeline_count > 0 && audio.current_timeline_id === null}<a
                    class="text-xs font-semibold text-warning underline"
                    href={studioTrackTimeline(projectId, trackId, audio.id)}
                    >{m.studio_timeline_review_timing()}</a
                  >{:else if audio.current_timeline_id !== null}<span class="text-xs text-accent"
                    >{audio.timeline_complete
                      ? m.studio_audio_timed()
                      : m.studio_audio_partly_timed()}</span
                  >{/if}
                {#if audio.origin === 'suno' && audio.external}<a
                    href={`https://suno.com/song/${encodeURIComponent(audio.external.ref)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${m.studio_audio_open_in_suno()} v${audio.version_number}`}
                    class="inline-flex items-center gap-1 text-xs text-accent"
                    >{m.studio_audio_open_in_suno()}
                    <ExternalLink size={13} aria-hidden="true" /></a
                  >{/if}
                <span class="text-xs text-text-dim">{formatRelativeDate(audio.created_at)}</span>
                <span class="ml-auto font-mono text-xs tabular-nums text-text-muted"
                  >{formatCountdown(audio.duration_ms)}</span
                >
              </div>
              <AudioPlayer media={audio.asset} variant="compact" label={audio.label ?? undefined} />
              <ContextMenu items={menuItems(audio)}>
                {#snippet children(menu)}
                  <button
                    type="button"
                    data-audio-menu
                    aria-label={m.studio_audio_actions({ number: String(audio.version_number) })}
                    aria-haspopup="menu"
                    aria-expanded={menu.expanded}
                    onclick={menu.toggle}
                    class="ml-auto flex h-9 w-9 items-center justify-center rounded-lg border border-border text-text-muted hover:bg-surface-hover"
                  >
                    <MoreHorizontal size={18} aria-hidden="true" />
                  </button>
                {/snippet}
              </ContextMenu>
            </li>
          {/each}
        </ul>
        {#if audioQuery.isFetchNextPageError}
          <p
            class="last:rounded-b-xl border-t border-warning/30 bg-warning/10 p-3 text-xs text-warning"
            role="status"
          >
            {m.studio_audio_load_error()}
            <button
              type="button"
              class="ml-2 underline"
              onclick={() => void audioQuery.fetchNextPage()}>{m.common_retry()}</button
            >
          </p>
        {/if}
        {#if audioQuery.hasNextPage}
          <div class="last:rounded-b-xl border-t border-border p-3 text-center">
            <button
              type="button"
              disabled={audioQuery.isFetchingNextPage}
              class="text-sm font-semibold text-accent disabled:opacity-50"
              onclick={() => void audioQuery.fetchNextPage()}
            >
              {audioQuery.isFetchingNextPage ? m.common_loading() : m.studio_audio_show_more()}
            </button>
          </div>
        {/if}
      {/if}
    {/if}
  </div>
</section>

{#if renameTarget}
  <EntityNameDialog
    title={m.studio_audio_rename()}
    inputLabel={m.studio_audio_label()}
    inputId="track-audio-rename"
    bind:value={renameValue}
    maxLength={AUDIO_LABEL_MAX * 4}
    required={false}
    cancelLabel={m.common_cancel()}
    submitLabel={m.common_save()}
    isPending={patchMutation.isPending}
    error={renameError || undefined}
    submitDisabled={renameClientIssue !== null}
    onsubmit={saveRename}
    oncancel={closeRename}
  />
{/if}

{#if deleteTarget}
  <ConfirmDeleteModal
    title={m.studio_audio_delete()}
    message={deleteMessage(deleteTarget)}
    isPending={deleteMutation.isPending}
    confirmLabel={m.common_delete()}
    onconfirm={() => void confirmDelete()}
    oncancel={() => (deleteTarget = null)}
  />
{/if}
