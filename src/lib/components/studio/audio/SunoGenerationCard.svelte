<script lang="ts">
  import { ExternalLink } from '@lucide/svelte';
  import { tick } from 'svelte';
  import { createQuery, useQueryClient } from '@tanstack/svelte-query';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import { startSunoConnect, sunoKeys } from '$lib/queries/sunoLink';
  import { isAppDirty } from '$lib/services/appDirty';
  import { sunoErrorMessage } from '$lib/integrations/sunoErrors';
  import {
    isActiveGeneration,
    type SunoGeneration,
    type SunoSongVersion,
  } from '$lib/queries/sunoGeneration';
  import type { SunoDownloadFlow } from '$lib/studio/sunoDownloadFlow.svelte';
  import { studioTrack } from '$lib/studio/paths';
  import { controlsFromWire, sunoControlsLine } from '$lib/studio/sunoOptions';
  import { versionQueryOptions } from '$lib/queries/studioVersions';
  import type { TrackAudio } from '$lib/queries/studioTrackAudio';
  import {
    sunoGenerationFailureAction,
    sunoGenerationFailureMessage,
  } from '$lib/integrations/sunoGenerationErrors';
  import { formatCountdown, formatRelativeDate } from '$lib/utils/format';
  import { appDisplayName } from '$lib/stores/product';
  import * as m from '$paraglide/messages';

  let {
    generation,
    projectId,
    trackId,
    downloadFlow,
    audioVersions,
    keepTargetId = null,
    keepTiming = $bindable(true),
    keepMakeCurrent = $bindable(false),
    dismissPending = false,
    onselectkeep,
    onkeep,
    ondismiss,
    onkept,
    onchoosevoice = () => {},
    artistProfileHref = null,
  }: {
    generation: SunoGeneration;
    projectId: string;
    trackId: string;
    downloadFlow: SunoDownloadFlow;
    audioVersions: TrackAudio[];
    keepTargetId?: string | null;
    keepTiming?: boolean;
    keepMakeCurrent?: boolean;
    dismissPending?: boolean;
    onselectkeep: (generation: SunoGeneration, song: SunoSongVersion) => void;
    onkeep: (generation: SunoGeneration, song: SunoSongVersion) => void;
    ondismiss: (songId: string) => Promise<void>;
    onkept: (audioId: string) => void;
    onchoosevoice?: () => void;
    artistProfileHref?: string | null;
  } = $props();

  const qc = useQueryClient();
  let brokenCovers = $state<string[]>([]);
  let dismissTarget = $state<SunoSongVersion | null>(null);
  let dismissError = $state('');
  let pendingConnect = $state<'reconnect' | 'allow_generating' | null>(null);
  let connectError = $state('');
  const active = $derived(isActiveGeneration(generation));
  const planVersion = createQuery(() => ({
    ...versionQueryOptions(generation.plan_version_id ?? ''),
    enabled: Boolean(generation.plan_version_id),
  }));
  const lyricsVersion = createQuery(() => ({
    ...versionQueryOptions(generation.lyrics_version_id ?? ''),
    enabled: Boolean(generation.lyrics_version_id),
  }));

  function voiceMeta(): string {
    if (
      generation.voice_id &&
      (generation.voice_source === 'artist' || generation.voice_source === 'request')
    ) {
      const voice = qc.getQueryData<import('$lib/queries/sunoVoices').SunoVoice>(
        sunoKeys.voice(generation.voice_id),
      );
      if (voice?.name) return m.suno_generation_voice_named({ name: voice.name });
    }
    if (generation.voice_source === 'artist') return m.suno_generation_voice_artist();
    if (generation.voice_source === 'request') return m.suno_generation_voice_request();
    return m.suno_generation_voice_none();
  }

  function songTitle(song: SunoSongVersion): string {
    return song.title || m.suno_song_default_title({ number: String(song.position + 1) });
  }

  function keptLabel(song: SunoSongVersion): string {
    const audio = audioVersions.find((item) => item.id === song.kept_audio_id);
    return audio
      ? m.suno_song_kept({ number: String(audio.version_number) })
      : m.suno_song_kept_unknown();
  }

  /** §18: active generations expose only complete songs; terminal ones may still be finishing. */
  function canKeep(song: SunoSongVersion): boolean {
    if (song.kept_audio_id !== null) return false;
    if (isActiveGeneration(generation)) return song.status === 'complete';
    return song.status !== 'error';
  }

  const firstKeepable = $derived(generation.songs.find(canKeep) ?? null);
  let controlsMeta = $derived(
    generation.controls ? sunoControlsLine(controlsFromWire(generation.controls)) : '',
  );

  async function tryKeepingFirstSong() {
    const song = firstKeepable;
    if (!song) return;
    onselectkeep(generation, song);
    await tick();
    document
      .getElementById(`suno-generation-${generation.id}`)
      ?.querySelector<HTMLButtonElement>(
        `[data-song-id="${song.id}"] [data-song-keep-button]:not([disabled])`,
      )
      ?.focus();
  }

  async function runFailureAction(action: 'reconnect' | 'allow_generating') {
    const returnTo = `${studioTrack(projectId, trackId)}?suno=generate`;
    try {
      await startSunoConnect(returnTo, { generate: action === 'allow_generating' });
    } catch (error) {
      connectError = sunoErrorMessage(error) || m.suno_generate_error();
    }
  }

  function requestFailureAction(action: 'reconnect' | 'allow_generating') {
    connectError = '';
    if (isAppDirty()) pendingConnect = action;
    else void runFailureAction(action);
  }

  async function confirmDismiss() {
    if (!dismissTarget) return;
    dismissError = '';
    try {
      await ondismiss(dismissTarget.id);
      dismissTarget = null;
    } catch {
      dismissError = m.suno_keep_error();
    }
  }
</script>

<article
  id={`suno-generation-${generation.id}`}
  tabindex="-1"
  class="space-y-3 rounded-xl border border-border bg-surface p-4 focus-visible:outline-2 focus-visible:outline-accent"
>
  <header class="space-y-1">
    <div class="flex flex-wrap items-center gap-2">
      {#if generation.status === 'queued'}
        <span class="text-sm font-semibold">{m.suno_generation_waiting()}</span>
      {:else if generation.status === 'submitted'}
        <span class="inline-flex items-center gap-2 text-sm font-semibold" aria-live="polite">
          <span
            class="h-3 w-3 animate-spin rounded-full border-2 border-accent border-t-transparent"
            aria-hidden="true"
          ></span>
          {m.suno_generation_submitted()}
        </span>
      {:else if generation.status === 'failed'}
        <span class="text-sm font-semibold text-warning"
          >{sunoGenerationFailureMessage(generation)}</span
        >
        {@const failureAction = sunoGenerationFailureAction(generation.error_code)}
        {#if failureAction === 'reconnect'}
          <button
            type="button"
            class="text-sm font-semibold text-accent underline"
            onclick={() => requestFailureAction('reconnect')}
            >{m.suno_generation_action_reconnect()}</button
          >
        {:else if failureAction === 'allow_generating'}
          <button
            type="button"
            class="text-sm font-semibold text-accent underline"
            onclick={() => requestFailureAction('allow_generating')}
            >{m.suno_generation_action_allow()}</button
          >
        {:else if failureAction === 'try_keeping' && firstKeepable}
          <button
            type="button"
            class="text-sm font-semibold text-accent underline"
            onclick={() => void tryKeepingFirstSong()}>{m.suno_generation_action_keep()}</button
          >
        {:else if failureAction === 'choose_voice'}
          <button
            type="button"
            class="text-sm font-semibold text-accent underline"
            onclick={onchoosevoice}>{m.suno_generation_action_choose_voice()}</button
          >
          {#if generation.voice_source === 'artist' && artistProfileHref}
            <a class="text-sm font-semibold text-accent underline" href={artistProfileHref}>
              {m.suno_generation_action_artist_profile()}
            </a>
          {/if}
        {/if}
      {:else}
        <span class="text-sm font-semibold text-success">{m.suno_generation_ready()}</span>
      {/if}
      <span class="ml-auto text-xs text-text-muted"
        >{formatRelativeDate(generation.created_at)}</span
      >
    </div>
    <p class="text-xs text-text-muted">
      {#if generation.plan_version_id}
        {#if generation.lyrics_version_id === null}
          {m.suno_generation_plan_only({
            plan: planVersion.data ? String(planVersion.data.version_number) : '…',
          })}
        {:else}
          {m.suno_generation_plan_lyrics({
            plan: planVersion.data ? String(planVersion.data.version_number) : '…',
            lyrics: lyricsVersion.data ? String(lyricsVersion.data.version_number) : '…',
          })}
        {/if}
      {:else}{m.suno_generation_deleted()}{/if}
      {#if generation.model}
        · {m.suno_generation_model({ model: generation.model })}{/if}
      · {voiceMeta()}
      {#if generation.vocal_gender}
        · {generation.vocal_gender === 'male' ? m.suno_generate_male() : m.suno_generate_female()}
      {/if}
      {#if controlsMeta}
        · {controlsMeta}{/if}
    </p>
  </header>
  {#if connectError}<p role="alert" class="text-sm text-danger">{connectError}</p>{/if}

  <ul class="space-y-3">
    {#each generation.songs as song (song.id)}
      <li data-song-id={song.id} class="space-y-2 rounded-lg border border-border/70 p-3">
        <div class="flex items-center gap-3">
          {#if song.image_url && !brokenCovers.includes(song.id)}
            <img
              src={song.image_url}
              alt=""
              referrerpolicy="no-referrer"
              loading="lazy"
              decoding="async"
              onerror={() => (brokenCovers = [...brokenCovers, song.id])}
              class="h-12 w-12 rounded object-cover"
            />
          {:else}
            <div
              class="grid h-12 w-12 place-items-center rounded bg-surface-hover"
              aria-hidden="true"
            >
              ♫
            </div>
          {/if}
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-semibold">{songTitle(song)}</p>
            <p class="text-xs text-text-muted">
              {#if song.duration_ms !== null}{formatCountdown(
                  song.duration_ms,
                )}{:else if song.status === 'pending'}{m.suno_song_starting()}{:else if song.status === 'streaming'}{m.suno_song_finishing()}{:else}{m.suno_song_failed()}{/if}
            </p>
          </div>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          {#if song.song_url}
            <a
              href={song.song_url}
              target="_blank"
              rel="noopener noreferrer"
              data-song-listen
              aria-label={m.suno_song_listen_label({ title: songTitle(song) })}
              class="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-bg hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >{m.suno_song_listen()} <ExternalLink size={14} aria-hidden="true" /></a
            >
          {/if}
          {#if song.kept_audio_id}
            <button
              type="button"
              class="text-sm font-semibold text-accent underline"
              onclick={() => onkept(song.kept_audio_id!)}>{keptLabel(song)}</button
            >
          {:else}
            <button
              type="button"
              data-song-keep-button
              disabled={downloadFlow.locked || !canKeep(song)}
              title={downloadFlow.locked && downloadFlow.request?.song.id !== song.id
                ? m.suno_song_keep_locked()
                : undefined}
              class="rounded-lg border border-border px-3 py-1.5 text-sm disabled:opacity-50"
              onclick={() => onselectkeep(generation, song)}
            >
              {downloadFlow.request?.kind === 'keep' &&
              downloadFlow.request.song.id === song.id &&
              downloadFlow.busy
                ? m.suno_song_keep_progress()
                : m.suno_song_keep()}
            </button>
          {/if}
          <button
            type="button"
            disabled={active || dismissPending}
            class="rounded-lg border border-border px-3 py-1.5 text-sm disabled:opacity-50"
            onclick={() => (dismissTarget = song)}>{m.suno_song_dismiss()}</button
          >
        </div>
        {#if keepTargetId === song.id}
          <div class="space-y-2 rounded-lg bg-surface-hover p-3">
            <label class="flex items-center gap-2 text-sm"
              ><input
                type="checkbox"
                data-keep-timing
                bind:checked={keepTiming}
              />{m.suno_keep_timing()}</label
            >
            <label class="flex items-center gap-2 text-sm"
              ><input
                type="checkbox"
                bind:checked={keepMakeCurrent}
              />{m.suno_keep_make_current()}</label
            >
            <button
              type="button"
              data-keep-confirm
              disabled={downloadFlow.locked}
              class="rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-bg disabled:opacity-50"
              onclick={() => onkeep(generation, song)}>{m.suno_song_keep()}</button
            >
          </div>
        {/if}
      </li>
    {/each}
  </ul>
</article>

{#if dismissTarget}
  <ConfirmDialog
    title={m.suno_dismiss_title()}
    message={m.suno_dismiss_message({ product: $appDisplayName })}
    tone="danger"
    confirmLabel={m.suno_song_dismiss()}
    error={dismissError}
    isPending={dismissPending}
    oncancel={() => (dismissTarget = null)}
    onconfirm={() => void confirmDismiss()}
  />
{/if}
{#if pendingConnect}
  <ConfirmDialog
    title={m.suno_leave_title()}
    message={m.suno_leave_unsaved()}
    confirmLabel={m.suno_leave_confirm()}
    oncancel={() => (pendingConnect = null)}
    onconfirm={() => {
      const action = pendingConnect;
      pendingConnect = null;
      if (action) void runFailureAction(action);
    }}
  />
{/if}
