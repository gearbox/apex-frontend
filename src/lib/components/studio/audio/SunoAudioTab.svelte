<script lang="ts">
  import { createInfiniteQuery, createQuery, useQueryClient } from '@tanstack/svelte-query';
  import { AudioLines } from '@lucide/svelte';
  import { onMount, untrack } from 'svelte';
  import type { components } from '$lib/api/types';
  import { ApiRequestError } from '$lib/api/errors';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import {
    sunoKeys,
    sunoSongsInfiniteQueryOptions,
    noteSunoConnectionError,
    startSunoConnect,
    type SunoState,
  } from '$lib/queries/sunoLink';
  import {
    sunoErrorMessage,
    sunoImportErrorMessage,
    sunoRetryable,
  } from '$lib/integrations/sunoErrors';
  import type { SunoDownloadFlow, SunoDownloadRequest } from '$lib/studio/sunoDownloadFlow.svelte';
  import { studioIntegrations, studioProjectSettings, studioTrack } from '$lib/studio/paths';
  import { projectQueryOptions } from '$lib/queries/studioProjects';
  import { validationIssues } from '$lib/studio/formErrors';
  import { ROUTES } from '$lib/utils/routes';
  import { formatCountdown, formatRelativeDate } from '$lib/utils/format';
  import { appDisplayName } from '$lib/stores/product';
  import * as m from '$paraglide/messages';

  type Song = components['schemas']['SunoSongOut'];
  let {
    projectId,
    trackId,
    track,
    connection,
    connectionRefreshError = false,
    retryConnection = () => {},
    flow,
    connectBlocked,
    connectWarning = () => m.suno_leave_unsaved(),
    replayCount = 0,
    onimport,
    onconfirmcredit,
    onretry,
  }: {
    projectId: string;
    trackId: string;
    track: components['schemas']['TrackDetail'];
    connection: SunoState;
    connectionRefreshError?: boolean;
    retryConnection?: () => void;
    flow: SunoDownloadFlow;
    connectBlocked: () => boolean;
    connectWarning?: () => string;
    replayCount?: number;
    onimport: (request: SunoDownloadRequest) => void;
    onconfirmcredit: () => void;
    onretry: () => void;
  } = $props();
  const qc = useQueryClient();
  const project = createQuery(() => projectQueryOptions(projectId));
  const songs = createInfiniteQuery(() => ({
    ...sunoSongsInfiniteQueryOptions(),
    enabled: connection === 'active',
  }));
  let picked = $state<Song | null>(null);
  let documents = $state<'import' | 'current' | 'none'>(
    untrack(() => (flow.request?.kind === 'import' ? flow.request.documents : 'import')),
  );
  let timing = $state(
    untrack(() => (flow.request?.kind === 'import' ? flow.request.timing : true)),
  );
  let makeCurrent = $state(
    untrack(() => (flow.request?.kind === 'import' ? flow.request.makeCurrent : false)),
  );
  let connectError = $state('');
  let connecting = $state(false);
  let confirmLeave = $state(false);
  let brokenCovers = $state<string[]>([]);
  let now = $state(Date.now());
  let rows = $derived(songs.data?.pages.flatMap((page) => page.items) ?? []);
  let importRequest = $derived(flow.request?.kind === 'import' ? flow.request : null);
  let showingStep = $derived(
    Boolean(picked || (importRequest && (flow.locked || flow.phase === 'failed'))),
  );
  let activeSong = $derived(
    picked ??
      rows.find((song) => song.id === importRequest?.song.id) ??
      (importRequest
        ? {
            id: importRequest.song.id,
            title: importRequest.song.title,
            image_url: importRequest.song.imageUrl,
            duration_ms: importRequest.song.durationMs,
            has_lyrics: importRequest.documents !== 'none',
            created_at: '',
          }
        : null),
  );
  let seconds = $derived(Math.max(0, Math.ceil(((flow.retryAt ?? now) - now) / 1000)));
  onMount(() => {
    const timer = setInterval(() => {
      now = Date.now();
    }, 1000);
    return () => clearInterval(timer);
  });
  $effect(() => {
    if (replayCount > 0) picked = null;
  });
  $effect(() => {
    if (!songs.error) return;
    if (songs.error instanceof ApiRequestError && songs.error.error === 'invalid_cursor') {
      void qc.resetQueries({ queryKey: sunoKeys.songs() });
    } else noteSunoConnectionError(qc, songs.error);
  });
  $effect(() => {
    if (
      flow.phase === 'failed' &&
      flow.error instanceof ApiRequestError &&
      flow.error.error === 'suno_song_has_no_lyrics'
    )
      documents = 'none';
  });
  function choose(song: Song) {
    if (song.duration_ms === null || flow.locked) return;
    picked = song;
    documents = song.has_lyrics ? 'import' : 'none';
    timing = true;
    makeCurrent = track.current_audio === null;
    if (!flow.busy) flow.reset();
  }
  function submit() {
    if (!activeSong || activeSong.duration_ms === null || flow.locked) return;
    onimport({
      kind: 'import',
      trackTitle: track.title,
      song: {
        id: activeSong.id,
        title: activeSong.title,
        imageUrl: activeSong.image_url,
        durationMs: activeSong.duration_ms,
      },
      documents,
      timing: documents === 'none' ? false : timing,
      makeCurrent,
    });
  }
  async function connect() {
    confirmLeave = false;
    connecting = true;
    connectError = '';
    try {
      await startSunoConnect(`${studioTrack(projectId, trackId)}?suno=add`);
    } catch (error) {
      connectError = sunoErrorMessage(error);
    } finally {
      connecting = false;
    }
  }
</script>

<div class="space-y-4">
  {#if connectionRefreshError}
    <p role="status" class="text-warning">
      {m.studio_refresh_error()}
      <button type="button" class="underline" onclick={retryConnection}>{m.common_retry()}</button>
    </p>
  {/if}
  {#if connection === 'not_connected' || connection === 'reauth'}
    <p class="text-sm text-text-muted">
      {connection === 'reauth'
        ? m.suno_status_reauth()
        : m.suno_explain({ product: $appDisplayName })}
    </p>
    <button
      type="button"
      class="rounded-lg bg-accent px-4 py-2 font-semibold text-bg disabled:opacity-50"
      disabled={connecting}
      onclick={() => (connectBlocked() ? (confirmLeave = true) : void connect())}
      >{connecting
        ? m.suno_connecting()
        : connection === 'reauth'
          ? m.suno_reconnect()
          : m.suno_connect()}</button
    >
    {#if connectError}<p role="alert" class="text-danger">{connectError}</p>{/if}
  {:else if connection === 'error'}
    <p role="alert">{m.suno_songs_error()}</p>
    <button
      type="button"
      class="underline"
      onclick={() => void qc.invalidateQueries({ queryKey: sunoKeys.connection() })}
      >{m.common_retry()}</button
    >
  {:else if connection === 'active'}
    <div hidden={showingStep} class="space-y-3">
      {#if songs.isPending}<p role="status">{m.common_loading()}</p>
      {:else if songs.isLoadingError && !(songs.error instanceof ApiRequestError && songs.error.error === 'invalid_cursor')}
        <p role="alert">
          {songs.error instanceof ApiRequestError && songs.error.error === 'suno_access_not_enabled'
            ? m.suno_access_not_enabled()
            : sunoErrorMessage(songs.error) || m.suno_songs_error()}
        </p>
        {#if songs.error instanceof ApiRequestError && songs.error.error === 'suno_access_not_enabled'}<a
            href="https://suno.com/mcp"
            target="_blank"
            rel="noopener noreferrer"
            class="underline">{m.suno_access_not_enabled_link()}</a
          >{/if}
        <button type="button" class="underline" onclick={() => void songs.refetch()}
          >{m.common_retry()}</button
        >
      {:else}
        {#if songs.isError && rows.length && !(songs.error instanceof ApiRequestError && songs.error.error === 'invalid_cursor')}<p
            role="status"
          >
            {m.suno_songs_error()}
            <button
              type="button"
              class="underline"
              onclick={() =>
                songs.isFetchNextPageError ? void songs.fetchNextPage() : void songs.refetch()}
              >{m.common_retry()}</button
            >
          </p>{/if}
        {#if flow.request?.kind === 'keep' && flow.locked}<p
            role="status"
            class="rounded-lg border border-border p-3"
          >
            {m.suno_keep_another_in_progress()}
          </p>{/if}
        {#if !rows.length}<p>{m.suno_songs_empty()}</p>{/if}
        <ul class="space-y-2">
          {#each rows as song (song.id)}
            <li>
              <button
                type="button"
                disabled={song.duration_ms === null || flow.locked}
                onclick={() => choose(song)}
                class="flex w-full items-center gap-3 rounded-lg border border-border p-2 text-left disabled:opacity-50"
              >
                {#if song.image_url && !brokenCovers.includes(song.id)}<img
                    src={song.image_url}
                    alt=""
                    referrerpolicy="no-referrer"
                    loading="lazy"
                    decoding="async"
                    onerror={() => (brokenCovers = [...brokenCovers, song.id])}
                    class="h-12 w-12 rounded object-cover"
                  />{:else}<AudioLines class="h-12 w-12 p-2" aria-hidden="true" />{/if}
                <span class="min-w-0 flex-1"
                  ><span class="block truncate font-semibold">{song.title}</span>
                  <span class="text-xs text-text-muted"
                    >{song.duration_ms === null
                      ? m.suno_song_generating()
                      : formatCountdown(song.duration_ms)} · {formatRelativeDate(
                      song.created_at,
                    )}</span
                  ></span
                >
                {#if !song.has_lyrics}<span class="text-xs">{m.suno_song_no_lyrics()}</span>{/if}
              </button>
            </li>
          {/each}
        </ul>
        {#if songs.hasNextPage}<button
            type="button"
            class="underline"
            disabled={songs.isFetchingNextPage}
            onclick={() => void songs.fetchNextPage()}
            >{songs.isFetchingNextPage ? m.common_loading() : m.suno_songs_show_more()}</button
          >{/if}
      {/if}
    </div>
    {#if showingStep && activeSong}
      <div class="space-y-4">
        <button
          type="button"
          class="underline disabled:opacity-50"
          disabled={flow.locked}
          onclick={() => {
            picked = null;
            flow.reset();
          }}>{m.suno_import_back()}</button
        >
        {#if activeSong.image_url && !brokenCovers.includes(activeSong.id)}
          <img
            src={activeSong.image_url}
            alt=""
            referrerpolicy="no-referrer"
            loading="lazy"
            decoding="async"
            onerror={() => (brokenCovers = [...brokenCovers, activeSong.id])}
            class="h-16 w-16 rounded object-cover"
          />
        {:else}
          <AudioLines class="h-16 w-16 p-2" aria-hidden="true" />
        {/if}
        <h3 class="font-semibold">{activeSong.title}</h3>
        <p class="text-sm text-text-muted">{formatCountdown(activeSong.duration_ms ?? 0)}</p>
        <fieldset disabled={flow.locked} class="space-y-2">
          <legend class="font-semibold">{m.suno_import_documents_legend()}</legend>
          <label class="block"
            ><input
              type="radio"
              bind:group={documents}
              value="import"
              disabled={!activeSong.has_lyrics}
            />
            {m.suno_import_documents_import()}
            <small>{m.suno_import_documents_import_hint()}</small></label
          >
          {#if !activeSong.has_lyrics}<p class="text-sm text-text-muted">
              {m.suno_import_no_lyrics_reason()}
            </p>{/if}
          {#if track.current_plan}<label class="block"
              ><input type="radio" bind:group={documents} value="current" />
              {m.suno_import_documents_current()}
              <small>{m.suno_import_documents_current_hint()}</small></label
            >{/if}
          <label class="block"
            ><input type="radio" bind:group={documents} value="none" />
            {m.suno_import_documents_none()}
            <small>{m.suno_import_documents_none_hint()}</small></label
          >
          {#if documents !== 'none'}<label class="block"
              ><input type="checkbox" bind:checked={timing} /> {m.suno_import_timing()}</label
            >{/if}
          <label class="block"
            ><input type="checkbox" bind:checked={makeCurrent} />
            {m.suno_import_make_current()}</label
          >
        </fieldset>
        {#if flow.phase === 'importing'}<p role="status">{m.suno_import_running()}</p>
        {:else if flow.phase === 'waiting'}<p role="status">
            {m.suno_import_waiting({ seconds: String(seconds) })}
          </p>
          <button type="button" class="underline" onclick={() => flow.stopWaiting()}
            >{m.suno_import_cancel_wait()}</button
          >
        {:else if flow.phase === 'failed'}<p role="alert" class="text-danger">
            {sunoImportErrorMessage(flow.error)}
          </p>
          {#if validationIssues(flow.error).some((issue) => issue.code === 'language_required')}
            <a
              class="text-accent underline"
              href={project.data?.artist_id
                ? `${ROUTES.artists}/${encodeURIComponent(project.data.artist_id)}`
                : studioProjectSettings(projectId)}>{m.suno_error_language_link()}</a
            >
          {/if}
          {#if sunoRetryable(flow.error)}<button type="button" class="underline" onclick={onretry}
              >{m.suno_import_try_again()}</button
            >{/if}{/if}
        {#if !flow.locked}<button
            type="button"
            class="rounded-lg bg-accent px-4 py-2 font-semibold text-bg"
            onclick={submit}>{m.suno_import_submit()}</button
          >{/if}
      </div>
    {/if}
  {:else}<p>{m.common_loading()}</p>{/if}
  <a href={studioIntegrations()} class="block text-sm text-accent underline"
    >{m.suno_manage_connection()}</a
  >
</div>
{#if flow.phase === 'needs_credit' && flow.request?.kind === 'import'}<ConfirmDialog
    title={m.suno_credit_title()}
    message={m.suno_credit_message()}
    confirmLabel={m.suno_credit_confirm()}
    oncancel={() => flow.declineCredit()}
    onconfirm={onconfirmcredit}
    >{#if flow.creditsRemaining !== null}<p>
        {m.suno_credit_remaining({ count: String(flow.creditsRemaining) })}
      </p>{/if}</ConfirmDialog
  >{/if}
{#if confirmLeave}<ConfirmDialog
    title={m.suno_leave_title()}
    message={connectWarning()}
    confirmLabel={m.suno_leave_confirm()}
    oncancel={() => (confirmLeave = false)}
    onconfirm={() => void connect()}
  />{/if}
