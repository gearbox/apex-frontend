<script lang="ts">
  import { onDestroy } from 'svelte';
  import { page } from '$app/stores';
  import { goto } from '$app/navigation';
  import { ArrowLeft } from '@lucide/svelte';
  import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
  import { ApiRequestError } from '$lib/api/errors';
  import type { components } from '$lib/api/types';
  import MediaAudio from '$lib/media/MediaAudio.svelte';
  import { saveTextFile } from '$lib/media/save';
  import { addToast } from '$lib/stores/toasts';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { timelineCoverage } from '$lib/studio/timeline/coverage';
  import type { PlanSection } from '$lib/studio/timeline/order';
  import { orderLyrics } from '$lib/studio/timeline/order';
  import { defaultTimelineVersion } from '$lib/studio/timeline/defaultVersion';
  import type { TimelineZoom } from '$lib/studio/timeline/viewport';
  import { timelineExportFilename } from '$lib/studio/timeline/export';
  import { studioTrack, studioTrackTimeline } from '$lib/studio/paths';
  import { timelineError } from '$lib/studio/formErrors';
  import { trackQueryOptions } from '$lib/queries/studioTracks';
  import { versionQueryOptions } from '$lib/queries/studioVersions';
  import {
    audioVersionQueryOptions,
    deleteTimelineMutationOptions,
    exportTimeline,
    setCurrentTimelineMutationOptions,
    timelineQueryOptions,
    timelinesQueryOptions,
    type TimelineFormat,
    type TimelineSummary,
  } from '$lib/queries/studioTimelines';
  import { TimelinePlayback } from '$lib/studio/timeline/playback.svelte';
  import TimelineCoverage from './TimelineCoverage.svelte';
  import TimelineLyricsList from './TimelineLyricsList.svelte';
  import TimelineTransport from './TimelineTransport.svelte';
  import TimelineVersions from './TimelineVersions.svelte';
  import TimelineViewport from './TimelineViewport.svelte';
  import SunoDraftBanner from './SunoDraftBanner.svelte';
  import * as m from '$paraglide/messages';

  type LyricsSection = components['schemas']['LyricsSection'];
  type SectionSpan = components['schemas']['SectionSpan'];
  type LineSpan = components['schemas']['LineSpan'];

  let { projectId, trackId, audioId }: { projectId: string; trackId: string; audioId: string } =
    $props();
  const qc = useQueryClient();
  const audio = createQuery(() => audioVersionQueryOptions(trackId, audioId));
  const track = createQuery(() => trackQueryOptions(trackId));
  const timelinesQuery = createQuery(() => timelinesQueryOptions(trackId, audioId));
  const setCurrentMutation = createMutation(() =>
    setCurrentTimelineMutationOptions(qc, trackId, audioId),
  );
  const deleteMutation = createMutation(() => deleteTimelineMutationOptions(qc, trackId, audioId));
  const sessions = componentSession();
  const playback = new TimelinePlayback(0);
  let requestedVersionId = $derived($page.url.searchParams.get('version'));
  let missingTimelineIds = $state<Set<string>>(new Set());
  let missingTimelineNotices = $state<Set<string>>(new Set());
  let unknownVersionNotice = $state<string | null>(null);
  let zoom = $state<TimelineZoom>(1);
  let follow = $state(true);

  const timelineRows = $derived(timelinesQuery.data?.items ?? []);
  const requestedRow = $derived(
    requestedVersionId
      ? timelineRows.find((timeline) => timeline.id === requestedVersionId)
      : undefined,
  );
  const defaultRow = $derived(
    defaultTimelineVersion(timelineRows.filter((timeline) => !missingTimelineIds.has(timeline.id))),
  );
  const shownSummary = $derived(
    requestedRow && !missingTimelineIds.has(requestedRow.id) ? requestedRow : defaultRow,
  );
  const timelineQuery = createQuery(() => ({
    ...timelineQueryOptions(trackId, shownSummary?.id ?? ''),
    enabled: Boolean(shownSummary?.id),
  }));
  const shownTimeline = $derived(
    timelineQuery.data?.id === shownSummary?.id ? timelineQuery.data : undefined,
  );
  const planQuery = createQuery(() => ({
    ...versionQueryOptions(audio.data?.plan_version_id ?? ''),
    enabled: Boolean(audio.data?.plan_version_id),
  }));
  const lyricsQuery = createQuery(() => ({
    ...versionQueryOptions(audio.data?.lyrics_version_id ?? ''),
    enabled: Boolean(audio.data?.lyrics_version_id),
  }));
  const plan = $derived(planQuery.data?.kind === 'plan' ? planQuery.data : undefined);
  const lyrics = $derived(lyricsQuery.data?.kind === 'lyrics' ? lyricsQuery.data : undefined);
  const planSections = $derived((plan?.content.sections ?? []) as PlanSection[]);
  const lyricsSections = $derived((lyrics?.content.sections ?? []) as LyricsSection[]);
  const sectionSpans = $derived((shownTimeline?.content.sections ?? []) as SectionSpan[]);
  const lineSpans = $derived((shownTimeline?.content.lines ?? []) as LineSpan[]);
  const groups = $derived(orderLyrics(planSections, lyricsSections));
  const coverage = $derived(
    timelineCoverage(
      planSections,
      audio.data?.lyrics_version_id ? lyricsSections : null,
      shownTimeline?.content ?? { sections: [], lines: [] },
    ),
  );
  const audioDeleted = $derived(
    audio.isLoadingError &&
      audio.error instanceof ApiRequestError &&
      audio.error.error === 'audio_version_not_found',
  );
  const timelineDeleted = $derived(
    timelineQuery.isLoadingError &&
      timelineQuery.error instanceof ApiRequestError &&
      timelineQuery.error.error === 'timeline_not_found',
  );
  const audioLabel = $derived(
    audio.data?.label ||
      m.studio_timeline_audio_label({ number: String(audio.data?.version_number ?? '') }),
  );

  $effect(() => {
    const id = requestedVersionId;
    if (!id || !timelinesQuery.isSuccess || timelineRows.some((timeline) => timeline.id === id))
      return;
    if (unknownVersionNotice === id) return;
    unknownVersionNotice = id;
    addToast({ type: 'info', message: m.studio_timeline_version_unavailable() });
  });

  $effect(() => {
    const summary = shownSummary;
    const error = timelineQuery.error;
    if (
      !summary ||
      !timelineQuery.isLoadingError ||
      !(error instanceof ApiRequestError) ||
      error.error !== 'timeline_not_found'
    )
      return;
    missingTimelineIds = new Set([...missingTimelineIds, summary.id]);
    if (!missingTimelineNotices.has(summary.id)) {
      missingTimelineNotices = new Set([...missingTimelineNotices, summary.id]);
      addToast({ type: 'info', message: m.studio_timeline_version_unavailable() });
    }
  });

  $effect(() => {
    playback.durationMs = audio.data?.duration_ms ?? 0;
  });

  $effect(() => {
    if (
      import.meta.env.DEV &&
      shownTimeline &&
      plan &&
      coverage.completeByCounts !== shownTimeline.is_complete
    ) {
      console.warn('Timeline completeness differs from server is_complete.', {
        timelineId: shownTimeline.id,
        server: shownTimeline.is_complete,
        counts: coverage.completeByCounts,
      });
    }
  });

  onDestroy(() => playback.destroy());

  function isKeyboardControl(event: KeyboardEvent): boolean {
    const target = event.target;
    return (
      target instanceof Element &&
      Boolean(target.closest('input, textarea, select, button, [contenteditable="true"]'))
    );
  }

  function handleKeydown(event: KeyboardEvent) {
    if (isKeyboardControl(event)) return;
    if (event.code === 'Space' || event.key === ' ') {
      event.preventDefault();
      playback.toggle();
      return;
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const step = event.shiftKey ? 1000 : 5000;
      playback.seek(playback.currentMs + (event.key === 'ArrowLeft' ? -step : step));
    }
  }

  function showTimeline(summary: TimelineSummary) {
    void goto(studioTrackTimeline(projectId, trackId, audioId, summary.id), {
      keepFocus: true,
      noScroll: true,
    });
  }

  async function setCurrent(timelineId: string | null) {
    const captured = sessions.capture();
    const requestTimelineId = timelineId;
    try {
      await setCurrentMutation.mutateAsync(requestTimelineId);
      if (!captured.active) {
        addToast({ type: 'info', message: m.studio_timeline_current_set() });
        return;
      }
      addToast({
        type: 'success',
        message: m.studio_timeline_current_set(),
      });
    } catch (error) {
      const message = timelineError(error);
      if (message) addToast({ type: 'error', message });
    }
  }

  async function deleteTimeline(timelineId: string): Promise<boolean> {
    const captured = sessions.capture();
    const requestTimelineId = timelineId;
    try {
      await deleteMutation.mutateAsync(requestTimelineId);
      if (!captured.active) {
        addToast({ type: 'info', message: m.studio_timeline_deleted() });
        return true;
      }
      addToast({ type: 'success', message: m.studio_timeline_deleted() });
      return true;
    } catch (error) {
      if (error instanceof ApiRequestError && error.error === 'timeline_not_found') {
        addToast({ type: 'info', message: m.studio_timeline_delete_missing() });
        return true;
      }
      const message = timelineError(error);
      if (message) addToast({ type: 'error', message });
      return false;
    }
  }

  async function exportVersion(summary: TimelineSummary, format: TimelineFormat) {
    const captured = sessions.capture();
    const requestTimelineId = summary.id;
    const trackTitle = track.data?.title ?? 'timeline';
    const audioVersionNumber = audio.data?.version_number ?? 0;
    const timelineVersionNumber = summary.version_number;
    try {
      const result = await exportTimeline(requestTimelineId, format);
      if (!captured.active) {
        addToast({ type: 'info', message: m.studio_timeline_export_ready() });
        return;
      }
      const noLyrics = result.warnings.some((warning) => warning.code === 'no_lyrics');
      if (noLyrics) {
        addToast({ type: 'info', message: m.studio_timeline_no_lyrics() });
        return;
      }
      const filename = timelineExportFilename(
        trackTitle,
        audioVersionNumber,
        timelineVersionNumber,
        format,
      );
      const mime = format === 'lrc' ? 'text/plain' : 'application/x-subrip';
      const outcome = await saveTextFile(result.text, filename, mime);
      if (outcome === 'cancelled') return;
      addToast({ type: 'success', message: m.studio_timeline_export_saved() });
      for (const warning of result.warnings) {
        if (warning.code === 'untimed_lines') {
          addToast({
            type: 'info',
            message: m.studio_timeline_untimed_lines({ count: String(warning.count ?? 0) }),
          });
        } else if (warning.code === 'inferred_word_timings') {
          addToast({
            type: 'warning',
            message: m.studio_timeline_inferred_words({ count: String(warning.count ?? 0) }),
          });
        }
      }
    } catch {
      if (captured.active) addToast({ type: 'error', message: m.studio_timeline_export_error() });
      else addToast({ type: 'info', message: m.studio_timeline_export_ready() });
    }
  }

  function retryAudio() {
    void audio.refetch();
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<main class="min-w-0 px-4 pb-[calc(24px+env(safe-area-inset-bottom))] pt-5 md:px-6">
  {#if audio.data}
    <MediaAudio
      media={audio.data.asset}
      preload="metadata"
      onaudioelement={(element) => playback.attach(element)}
      class="hidden"
    />
  {/if}

  {#if audio.isPending}
    <h1 class="font-display text-2xl font-semibold text-text">{m.studio_timeline_title()}</h1>
    <p role="status" class="mt-4 text-sm text-text-muted">{m.common_loading()}</p>
  {:else if audio.isLoadingError || !audio.data}
    <h1 class="font-display text-2xl font-semibold text-text">{m.studio_timeline_title()}</h1>
    <div
      class="mt-4 max-w-xl rounded-xl border border-border bg-surface p-4"
      role={audioDeleted ? 'status' : 'alert'}
    >
      <p class="text-sm text-text">
        {audioDeleted ? m.studio_timeline_audio_gone() : m.studio_timeline_loading_error()}
      </p>
      <div class="mt-3 flex gap-4 text-sm">
        <a class="font-semibold text-accent underline" href={studioTrack(projectId, trackId)}
          >{m.studio_timeline_back_to_track()}</a
        >
        {#if !audioDeleted}<button
            type="button"
            class="font-semibold text-accent underline"
            onclick={retryAudio}>{m.common_retry()}</button
          >{/if}
      </div>
    </div>
  {:else}
    <header class="mb-5 space-y-3">
      <a
        href={studioTrack(projectId, trackId)}
        class="inline-flex items-center gap-2 text-sm font-semibold text-accent hover:underline"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        {m.studio_timeline_back_to_track()}
      </a>
      <p class="text-xs font-semibold uppercase tracking-wide text-text-muted">
        {track.data?.title ?? m.studio_timeline_title()}
      </p>
      <h1 class="font-display text-2xl font-semibold text-text">{audioLabel}</h1>
      {#if shownSummary}<TimelineCoverage {coverage} complete={shownSummary.is_complete} />{/if}
    </header>

    <div class="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div class="min-w-0">
        {#if timelinesQuery.isRefetchError && timelinesQuery.data}
          <div
            class="mb-3 flex items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning"
            role="status"
          >
            <span>{m.studio_timeline_list_error()}</span>
            <button
              type="button"
              class="font-semibold underline"
              onclick={() => void timelinesQuery.refetch()}>{m.common_retry()}</button
            >
          </div>
        {:else if timelinesQuery.isLoadingError && !timelinesQuery.data}
          <div
            class="mb-3 flex items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning"
            role="status"
          >
            <span>{m.studio_timeline_list_error()}</span>
            <button
              type="button"
              class="font-semibold underline"
              onclick={() => void timelinesQuery.refetch()}>{m.common_retry()}</button
            >
          </div>
        {/if}
        {#if planQuery.isError || lyricsQuery.isError}
          <div
            class="mb-3 flex items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning"
            role="status"
          >
            <span>{m.studio_timeline_linked_version_error()}</span>
            <button
              type="button"
              class="font-semibold underline"
              onclick={() => {
                void planQuery.refetch();
                void lyricsQuery.refetch();
              }}>{m.common_retry()}</button
            >
          </div>
        {/if}

        {#if shownSummary && timelineQuery.isRefetchError && timelineQuery.data}
          <div
            class="mb-3 flex items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning"
            role="status"
          >
            <span>{m.studio_timeline_document_error()}</span>
            <button
              type="button"
              class="font-semibold underline"
              onclick={() => void timelineQuery.refetch()}>{m.common_retry()}</button
            >
          </div>
        {/if}

        {#if shownSummary && timelineQuery.isLoadingError && !timelineDeleted}
          <div class="rounded-xl border border-border bg-surface p-4" role="alert">
            <p class="text-sm text-text">{m.studio_timeline_loading_error()}</p>
            <button
              type="button"
              class="mt-3 text-sm font-semibold text-accent underline"
              onclick={() => void timelineQuery.refetch()}>{m.common_retry()}</button
            >
          </div>
        {:else if shownTimeline}
          {#if shownTimeline.origin === 'aligner' && !shownTimeline.is_current}
            <SunoDraftBanner
              {coverage}
              complete={shownTimeline.is_complete}
              pending={setCurrentMutation.isPending}
              onmakecurrent={() => void setCurrent(shownTimeline.id)}
            />
          {/if}
          <div class="mt-4 space-y-4">
            <TimelineTransport
              currentMs={playback.currentMs}
              durationMs={playback.durationMs}
              paused={playback.paused}
              {zoom}
              {follow}
              ontoggle={() => playback.toggle()}
              onzoom={(level) => (zoom = level)}
              onfollowchange={(value) => (follow = value)}
            />
            <TimelineViewport
              assetRef={audio.data.asset.asset_ref ?? ''}
              durationMs={playback.durationMs}
              currentMs={playback.currentMs}
              sections={planSections}
              {sectionSpans}
              {lineSpans}
              onseek={(milliseconds) => playback.seek(milliseconds)}
              bind:zoom
              bind:follow
            />
            <TimelineLyricsList
              {groups}
              {sectionSpans}
              {lineSpans}
              currentMs={playback.currentMs}
              {follow}
              onseek={(milliseconds) => playback.seek(milliseconds)}
            />
          </div>
        {:else if timelineQuery.isPending && shownSummary}
          <p
            class="rounded-xl border border-border bg-surface p-4 text-sm text-text-muted"
            role="status"
          >
            {m.common_loading()}
          </p>
        {:else if timelinesQuery.isSuccess && timelineRows.length === 0}
          <p class="rounded-xl border border-dashed border-border p-4 text-sm text-text-muted">
            {m.studio_timeline_empty()}
          </p>
        {:else if timelinesQuery.isSuccess && !shownSummary}
          <p class="rounded-xl border border-dashed border-border p-4 text-sm text-text-muted">
            {m.studio_timeline_empty()}
          </p>
        {:else if timelinesQuery.isPending}
          <p
            class="rounded-xl border border-border bg-surface p-4 text-sm text-text-muted"
            role="status"
          >
            {m.common_loading()}
          </p>
        {/if}
      </div>

      {#if timelinesQuery.data}
        <TimelineVersions
          timelines={timelineRows}
          shownId={shownSummary?.id ?? ''}
          setCurrentPending={setCurrentMutation.isPending}
          deletePending={deleteMutation.isPending}
          onshow={showTimeline}
          onsetcurrent={setCurrent}
          ondelete={deleteTimeline}
          onexport={(summary, format: TimelineFormat) => void exportVersion(summary, format)}
        />
      {/if}
    </div>
  {/if}
</main>
