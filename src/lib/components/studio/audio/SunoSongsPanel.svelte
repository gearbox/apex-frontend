<script lang="ts">
  import { createInfiniteQuery, useQueryClient } from '@tanstack/svelte-query';
  import { onMount, tick } from 'svelte';
  import { page } from '$app/stores';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import SunoGenerationCard from './SunoGenerationCard.svelte';
  import {
    sunoGenerationsInfiniteQueryOptions,
    type SunoAccount,
    type SunoGeneration,
    type SunoSongVersion,
    type SunoGenerationState,
  } from '$lib/queries/sunoGeneration';
  import type {
    SunoDownloadDeps,
    SunoDownloadFlow,
    SunoDownloadOutcome,
  } from '$lib/studio/sunoDownloadFlow.svelte';
  import { trackAudioInfiniteQueryOptions, type TrackAudio } from '$lib/queries/studioTrackAudio';
  import { studioKeys } from '$lib/queries/studio';
  import { ApiRequestError } from '$lib/api/errors';
  import { sunoErrorMessage, sunoRetryable } from '$lib/integrations/sunoErrors';
  import { sunoKeepResultLines } from '$lib/integrations/sunoGenerationErrors';
  import { addToast } from '$lib/stores/toasts';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { getAuthEpoch, isAuthEpochCurrent } from '$lib/stores/authLifecycle';
  import * as m from '$paraglide/messages';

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
    generationState,
    account,
    submitPending = false,
    downloadFlow,
    downloadDeps,
    dismissSong,
    ongenerate,
    artistProfileHref = null,
    onadded,
    dismissPending = false,
  }: {
    projectId: string;
    trackId: string;
    track: import('$lib/api/types').components['schemas']['TrackDetail'];
    generationState: SunoGenerationState;
    account: AccountQuery;
    submitPending?: boolean;
    downloadFlow: SunoDownloadFlow;
    downloadDeps: () => SunoDownloadDeps;
    dismissSong: (songId: string) => Promise<unknown>;
    ongenerate: (options?: { voicePicker?: boolean }) => void;
    artistProfileHref?: string | null;
    onadded: (audio: TrackAudio) => void;
    dismissPending?: boolean;
  } = $props();

  const qc = useQueryClient();
  const generations = createInfiniteQuery(() => sunoGenerationsInfiniteQueryOptions(trackId, qc));
  const audioQuery = createInfiniteQuery(() => trackAudioInfiniteQueryOptions(trackId));
  const pageSession = componentSession();
  let keepTarget = $state<{ generation: SunoGeneration; song: SunoSongVersion } | null>(null);
  let keepTiming = $state(true);
  let keepMakeCurrent = $state(false);
  let now = $state(Date.now());
  let focusedGeneration = $state('');
  let rows = $derived(generations.data?.pages.flatMap((page) => page.items) ?? []);
  let audioVersions = $derived(audioQuery.data?.pages.flatMap((page) => page.items) ?? []);
  let songCount = $derived(rows.reduce((count, generation) => count + generation.songs.length, 0));
  let retrySeconds = $derived(Math.max(0, Math.ceil(((downloadFlow.retryAt ?? now) - now) / 1000)));
  let isKeepRequest = $derived(downloadFlow.request?.kind === 'keep');
  let keepInProgress = $derived(isKeepRequest && downloadFlow.phase !== 'idle');

  onMount(() => {
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(timer);
  });

  $effect(() => {
    const error = generations.error;
    if (!(error instanceof ApiRequestError) || error.error !== 'invalid_cursor') return;
    void qc.resetQueries({ queryKey: studioKeys.sunoGenerations(trackId), exact: true });
  });

  $effect(() => {
    const generationId = $page.url.searchParams.get('suno_generation');
    if (
      !generationId ||
      focusedGeneration === generationId ||
      !rows.some((row) => row.id === generationId)
    )
      return;
    focusedGeneration = generationId;
    void tick().then(() => {
      const card = document.getElementById(`suno-generation-${generationId}`);
      card?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      card?.focus();
    });
  });

  function selectKeep(generation: SunoGeneration, song: SunoSongVersion) {
    if (downloadFlow.locked) return;
    keepTarget = { generation, song };
    keepTiming = true;
    keepMakeCurrent = track.current_audio === null;
  }

  function handleOutcome(outcome: SunoDownloadOutcome, active: boolean): void {
    const { response, currentError } = outcome;
    const audio = response.result.audio;
    const title = downloadFlow.request?.trackTitle ?? track.title;
    if (response.status === 200) {
      addToast({
        type: 'info',
        message: active
          ? m.suno_keep_already({ number: String(audio.version_number) })
          : m.suno_keep_already_titled({ title, number: String(audio.version_number) }),
      });
      if (active) onadded(audio);
    } else {
      const base = active
        ? m.suno_keep_added({ number: String(audio.version_number) })
        : m.suno_keep_added_titled({ title, number: String(audio.version_number) });
      const message = [
        base,
        ...sunoKeepResultLines(response.result),
        response.result.reused_asset ? m.suno_import_reused() : null,
      ]
        .filter(Boolean)
        .join(' ');
      addToast({ type: 'success', message });
      if (active) onadded(audio);
    }
    if (currentError) addToast({ type: 'error', message: m.studio_audio_current_failed() });
    keepTarget = null;
    downloadFlow.reset();
  }

  async function runKeep(action: () => Promise<SunoDownloadOutcome | null>): Promise<void> {
    const session = pageSession.capture();
    const epoch = getAuthEpoch();
    const outcome = await action();
    if (!outcome) return;
    if (!isAuthEpochCurrent(epoch)) {
      downloadFlow.reset();
      return;
    }
    handleOutcome(outcome, session.active);
  }

  async function startKeep(generation: SunoGeneration, song: SunoSongVersion) {
    if (downloadFlow.locked) return;
    keepTarget = { generation, song };
    await runKeep(() =>
      downloadFlow.start(
        {
          kind: 'keep',
          trackTitle: track.title,
          song: {
            id: song.id,
            title: song.title ?? m.suno_song_default_title({ number: String(song.position + 1) }),
            imageUrl: song.image_url,
            durationMs: song.duration_ms,
          },
          generationId: generation.id,
          timing: keepTiming,
          makeCurrent: keepMakeCurrent,
        },
        downloadDeps(),
      ),
    );
  }

  async function confirmKeepCredit() {
    await runKeep(() => downloadFlow.confirmCredit(downloadDeps()));
  }

  async function retryKeep() {
    await runKeep(() => downloadFlow.retry(downloadDeps()));
  }

  function cancelKeepWait() {
    downloadFlow.stopWaiting();
  }

  async function dismiss(songId: string) {
    await dismissSong(songId);
  }

  function kept(audioId: string) {
    const audio = audioVersions.find((item) => item.id === audioId);
    if (audio) onadded(audio);
    else {
      const row = document.getElementById(`track-audio-row-${audioId}`);
      row?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    }
  }
</script>

{#if generationState !== 'off' && (rows.length > 0 || submitPending || generations.isLoadingError || keepInProgress)}
  <section class="mt-6 space-y-4" aria-labelledby="suno-songs-heading">
    <header class="flex flex-wrap items-start justify-between gap-3">
      <div class="space-y-1">
        <h2 id="suno-songs-heading" class="font-display text-xl font-semibold text-text">
          {m.suno_songs_title()}
        </h2>
        <p class="text-sm text-text-muted">{m.suno_songs_hint()}</p>
        {#if account.data}
          <p class="text-xs text-text-muted">
            {m.suno_songs_download_credits({
              count: String(account.data.download_credits_remaining),
            })}
          </p>
        {/if}
        {#if songCount >= 80}
          <p class="text-xs text-text-muted">
            {generations.hasNextPage
              ? m.suno_songs_count_at_least({ count: String(songCount) })
              : m.suno_songs_count({ count: String(songCount) })}
          </p>
        {/if}
      </div>
      <button
        type="button"
        class="rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-bg"
        onclick={() => ongenerate()}>{m.suno_songs_generate()}</button
      >
    </header>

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

    {#if generations.isLoadingError}
      <p role="alert" class="rounded-lg border border-danger/40 p-3 text-sm text-danger">
        {sunoErrorMessage(generations.error) || m.suno_songs_error()}
        <button type="button" class="underline" onclick={() => void generations.refetch()}
          >{m.common_retry()}</button
        >
      </p>
    {:else if generations.isPending}
      <p role="status">{m.common_loading()}</p>
    {:else}
      {#if generations.isRefetchError && rows.length}
        <p
          role="status"
          class="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning"
        >
          {m.studio_refresh_error()}
          <button type="button" class="underline" onclick={() => void generations.refetch()}
            >{m.common_retry()}</button
          >
        </p>
      {/if}
      {#if rows.length === 0 && !submitPending}<p class="text-sm text-text-muted">
          {m.suno_songs_empty()}
        </p>{/if}
      {#if submitPending}<p role="status" aria-live="polite" class="text-sm text-text-muted">
          {m.suno_generate_pending()}
        </p>{/if}
      {#if isKeepRequest && downloadFlow.busy}<p
          role="status"
          aria-live="polite"
          class="rounded-lg border border-border p-3 text-sm"
        >
          {m.suno_keep_another_in_progress()}
        </p>{/if}
      {#if downloadFlow.phase === 'waiting' && isKeepRequest}
        <p role="status" class="rounded-lg border border-border p-3 text-sm">
          {m.suno_keep_waiting({ seconds: String(retrySeconds) })}
          <button type="button" class="ml-2 underline" onclick={cancelKeepWait}
            >{m.suno_keep_cancel_wait()}</button
          >
        </p>
      {/if}
      {#if downloadFlow.phase === 'failed' && isKeepRequest}
        <p role="alert" class="rounded-lg border border-danger/40 p-3 text-sm text-danger">
          {sunoErrorMessage(downloadFlow.error) || m.suno_keep_error()}
          {#if sunoRetryable(downloadFlow.error)}<button
              type="button"
              class="ml-2 underline"
              onclick={() => void retryKeep()}>{m.suno_generate_try_again()}</button
            >{/if}
        </p>
      {/if}
      <div class="space-y-3">
        {#each rows as generation (generation.id)}
          <SunoGenerationCard
            {generation}
            {projectId}
            {trackId}
            {downloadFlow}
            {audioVersions}
            keepTargetId={keepTarget?.generation.id === generation.id ? keepTarget.song.id : null}
            bind:keepTiming
            bind:keepMakeCurrent
            {dismissPending}
            onselectkeep={selectKeep}
            onkeep={(selectedGeneration, song) => void startKeep(selectedGeneration, song)}
            ondismiss={dismiss}
            onkept={kept}
            onchoosevoice={() => ongenerate({ voicePicker: true })}
            {artistProfileHref}
          />
        {/each}
      </div>
      {#if generations.isFetchNextPageError}<p role="status" class="text-sm text-warning">
          {m.suno_songs_error()}
          <button type="button" class="underline" onclick={() => void generations.fetchNextPage()}
            >{m.common_retry()}</button
          >
        </p>{/if}
      {#if generations.hasNextPage}<button
          type="button"
          disabled={generations.isFetchingNextPage}
          class="text-sm font-semibold text-accent disabled:opacity-50"
          onclick={() => void generations.fetchNextPage()}
          >{generations.isFetchingNextPage ? m.common_loading() : m.suno_songs_show_more()}</button
        >{/if}
    {/if}
  </section>
{/if}

{#if downloadFlow.phase === 'needs_credit' && downloadFlow.request?.kind === 'keep'}
  <ConfirmDialog
    title={m.suno_keep_credit_title()}
    message={m.suno_keep_credit_message()}
    confirmLabel={m.suno_keep_credit_confirm()}
    oncancel={() => downloadFlow.declineCredit()}
    onconfirm={() => void confirmKeepCredit()}
  >
    {#if downloadFlow.creditsRemaining !== null}<p>
        {m.suno_songs_download_credits({ count: String(downloadFlow.creditsRemaining) })}
      </p>{/if}
  </ConfirmDialog>
{/if}
