<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { page } from '$app/stores';
  import { goto } from '$app/navigation';
  import { ArrowLeft } from '@lucide/svelte';
  import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
  import { ApiRequestError } from '$lib/api/errors';
  import type { components } from '$lib/api/types';
  import MediaAudio from '$lib/media/MediaAudio.svelte';
  import { saveTextFile } from '$lib/media/save';
  import { addToast, removeToast } from '$lib/stores/toasts';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { timelineCoverage } from '$lib/studio/timeline/coverage';
  import {
    docFromWire,
    docToWire,
    timelineContext,
    type TimelineDoc,
  } from '$lib/studio/timeline/document';
  import { TimelineEditor } from '$lib/studio/timeline/TimelineEditor.svelte';
  import { DraftAutosave } from '$lib/studio/draftAutosave.svelte';
  import {
    timelineDraftStore,
    type StoredTimelineDraft,
    type TimelineLinks,
  } from '$lib/studio/timeline/timelineDraftStore';
  import { seedFromPlan } from '$lib/studio/timeline/seed';
  import { nextTapTarget } from '$lib/studio/timeline/tapAlong';
  import { validateTimeline } from '$lib/studio/timeline/validate';
  import type { PlanSection } from '$lib/studio/timeline/order';
  import { lineKey, orderLyrics } from '$lib/studio/timeline/order';
  import { defaultTimelineVersion } from '$lib/studio/timeline/defaultVersion';
  import type { TimelineZoom } from '$lib/studio/timeline/viewport';
  import { timelineExportFilename } from '$lib/studio/timeline/export';
  import { TimelineExporter } from '$lib/studio/timeline/exporter.svelte';
  import { studioTrack, studioTrackTimeline } from '$lib/studio/paths';
  import { timelineError } from '$lib/studio/formErrors';
  import { trackQueryOptions } from '$lib/queries/studioTracks';
  import { studioKeys } from '$lib/queries/studio';
  import { versionQueryOptions } from '$lib/queries/studioVersions';
  import {
    audioVersionQueryOptions,
    createTimelineMutationOptions,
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
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import TimelineLyricsList from './TimelineLyricsList.svelte';
  import TimelineTransport from './TimelineTransport.svelte';
  import TimelineVersions from './TimelineVersions.svelte';
  import TimelineViewport from './TimelineViewport.svelte';
  import TimelineEditToolbar from './TimelineEditToolbar.svelte';
  import SectionInspector from './SectionInspector.svelte';
  import TapAlongPanel from './TapAlongPanel.svelte';
  import TimelineDraftBanner from './TimelineDraftBanner.svelte';
  import LeaveUnsavedSheet from '$lib/components/studio/editor/LeaveUnsavedSheet.svelte';
  import SaveBar, { type SaveStatus } from '$lib/components/studio/editor/SaveBar.svelte';
  import SunoDraftBanner from './SunoDraftBanner.svelte';
  import * as m from '$paraglide/messages';

  type LyricsSection = components['schemas']['LyricsSection'];

  let {
    projectId,
    trackId,
    audioId,
    userId,
  }: { projectId: string; trackId: string; audioId: string; userId: string } = $props();
  const qc = useQueryClient();
  const audio = createQuery(() => audioVersionQueryOptions(trackId, audioId));
  const track = createQuery(() => trackQueryOptions(trackId));
  const timelinesQuery = createQuery(() => timelinesQueryOptions(trackId, audioId));
  const setCurrentMutation = createMutation(() =>
    setCurrentTimelineMutationOptions(qc, trackId, audioId),
  );
  const deleteMutation = createMutation(() => deleteTimelineMutationOptions(qc, trackId, audioId));
  const createTimelineMutation = createMutation(() =>
    createTimelineMutationOptions(qc, trackId, audioId),
  );
  const sessions = componentSession();
  const playback = new TimelinePlayback(0);
  const draftUserId = untrack(() => userId);
  const draftAudioId = untrack(() => audioId);
  const editor = new TimelineEditor({
    store: timelineDraftStore,
    userId: draftUserId,
    audioId: draftAudioId,
    now: () => new Date(),
  });
  const autosave = new DraftAutosave({
    revision: () => editor.revision,
    needsLocalCopy: () => editor.dirty,
    persist: () => editor.persist(),
    store: timelineDraftStore,
    held: () => storedDraft !== null && !editor.active,
  });
  const exporter = new TimelineExporter({
    fetchExport: exportTimeline,
    save: saveTextFile,
    onempty: () => addToast({ type: 'info', message: m.studio_timeline_no_lyrics() }),
    onsaved: (warnings) => {
      addToast({ type: 'success', message: m.studio_timeline_export_saved() });
      for (const warning of warnings) {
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
    },
    onerror: (error) => {
      const message = timelineError(error, m.studio_timeline_export_error());
      if (message) addToast({ type: 'error', message });
    },
  });
  let requestedVersionId = $derived($page.url.searchParams.get('version'));
  let missingTimelineIds = $state<Set<string>>(new Set());
  let missingTimelineNotices = $state<Set<string>>(new Set());
  let unknownVersionNotice = $state<string | null>(null);
  let deletingShownTimelineId = $state<string | null>(null);
  let zoom = $state<TimelineZoom>(1);
  let follow = $state(true);
  let saving = $state(false);
  let saveError = $state('');
  let saveInvalid = $state(false);
  let useAsCurrent = $state(true);
  let storedDraft = $state<StoredTimelineDraft | null>(null);
  let confirmDiscard = $state(false);
  let baseMissing = $state(false);
  let lastTapStartMs: number | null = null;
  let inspector = $state<{ commitTypedTime: () => boolean }>();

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
  const shownDoc = $derived(docFromWire(shownTimeline?.content ?? { sections: [], lines: [] }));
  const doc = $derived(editor.doc ?? shownDoc);
  const sectionSpans = $derived(doc.sections);
  const lineSpans = $derived(doc.lines);
  const groups = $derived(orderLyrics(planSections, lyricsSections));
  const contextReady = $derived(
    planQuery.data?.kind === 'plan' &&
      (!audio.data?.lyrics_version_id || lyricsQuery.data?.kind === 'lyrics'),
  );
  const context = $derived(
    contextReady && audio.data
      ? timelineContext(
          audio.data.duration_ms,
          planSections,
          audio.data.lyrics_version_id ? lyricsSections : null,
        )
      : null,
  );
  const links = $derived<TimelineLinks | null>(
    audio.data?.plan_version_id
      ? {
          planVersionId: audio.data.plan_version_id,
          lyricsVersionId: audio.data.lyrics_version_id,
        }
      : null,
  );
  const linksChanged = $derived(
    editor.active &&
      (!editor.links ||
        !links ||
        editor.links.planVersionId !== links.planVersionId ||
        editor.links.lyricsVersionId !== links.lyricsVersionId),
  );
  const storedDraftUsable = $derived(
    Boolean(
      storedDraft &&
      context &&
      links &&
      storedDraft.links.planVersionId === links.planVersionId &&
      storedDraft.links.lyricsVersionId === links.lyricsVersionId &&
      validateTimeline(storedDraft.doc, context).length === 0,
    ),
  );
  const selectedSection = $derived(
    planSections.find((section) => section.id === editor.selectedId) ?? null,
  );
  const selectedSpan = $derived(doc.sections.find((span) => span.section_id === editor.selectedId));
  const selectedGroup = $derived(groups.find((group) => group.section.id === editor.selectedId));
  const tapTarget = $derived(playbackTarget());
  const tapLinesRemaining = $derived(
    selectedSection && context
      ? Math.max(
          0,
          (context.lineCounts.get(selectedSection.id) ?? 0) -
            doc.lines.filter((line) => line.section_id === selectedSection.id).length,
        )
      : 0,
  );
  const coverage = $derived(
    timelineCoverage(planSections, audio.data?.lyrics_version_id ? lyricsSections : null, doc),
  );
  const audioGone = $derived(
    (audio.error instanceof ApiRequestError && audio.error.error === 'audio_version_not_found') ||
      (timelinesQuery.error instanceof ApiRequestError &&
        timelinesQuery.error.error === 'audio_version_not_found'),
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
  const saveStatus = $derived<SaveStatus>(saving ? 'saving' : editor.dirty ? 'unsaved' : 'saved');
  const saveDisabled = $derived(
    saving || !editor.dirty || audioGone || linksChanged || saveInvalid,
  );
  const complete = $derived(
    editor.active ? coverage.completeByCounts : (shownSummary?.is_complete ?? false),
  );

  $effect(() => {
    // Keep the stored record held while the banner offers it; the autosaver must not overwrite it.
    const versionList = timelinesQuery.data;
    if (!contextReady || editor.active) return;
    void versionList;
    storedDraft = timelineDraftStore.load(userId, audioId);
  });

  onMount(() => {
    const refreshDraft = () => {
      if (document.visibilityState === 'visible' && contextReady && !editor.active) {
        storedDraft = timelineDraftStore.load(userId, audioId);
      }
    };
    document.addEventListener('visibilitychange', refreshDraft);
    return () => document.removeEventListener('visibilitychange', refreshDraft);
  });

  $effect(() => {
    const id = requestedVersionId;
    if (
      !id ||
      deletingShownTimelineId === id ||
      !timelinesQuery.isSuccess ||
      timelineRows.some((timeline) => timeline.id === id)
    )
      return;
    if (unknownVersionNotice === id) return;
    unknownVersionNotice = id;
    addToast({ type: 'info', message: m.studio_timeline_version_unavailable() });
  });

  $effect(() => {
    if (deletingShownTimelineId && requestedVersionId !== deletingShownTimelineId) {
      deletingShownTimelineId = null;
    }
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
    if (audioGone) playback.pause();
  });

  $effect(() => {
    if (
      import.meta.env.DEV &&
      shownTimeline &&
      !editor.active &&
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

  onDestroy(() => {
    exporter.destroy();
    editor.endTapping();
    playback.destroy();
  });

  $effect(() => {
    if (!exporter.fetching) return;
    const id = addToast({
      type: 'info',
      message: m.studio_timeline_export_preparing(),
      durationMs: 0,
    });
    return () => removeToast(id);
  });

  function isKeyboardControl(event: KeyboardEvent): boolean {
    const target = event.target;
    return (
      target instanceof Element &&
      Boolean(
        target.closest(
          'a[href], input, textarea, select, button, summary, .timeline-scroll, [contenteditable="true"], [role="slider"], [role="menuitem"], [role="tab"], [role="option"], dialog[open], [role="dialog"]',
        ),
      )
    );
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.defaultPrevented || document.querySelector('dialog[open], [role="dialog"]')) return;
    if (event.altKey) return;
    if (editor.active && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      void save();
      return;
    }
    if (editor.active && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, [contenteditable="true"]'))
        return;
      event.preventDefault();
      if (editor.tapping) undoLastTap();
      else editor.undo();
      return;
    }
    if (editor.tapping && event.key === 'Escape') {
      event.preventDefault();
      stopTapping();
      return;
    }
    if (
      editor.tapping &&
      event.code === 'KeyT' &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      !event.altKey &&
      !event.repeat
    ) {
      event.preventDefault();
      tapAtPlayhead();
      return;
    }
    if (
      event.ctrlKey ||
      event.metaKey ||
      ((event.code === 'Space' || event.key === ' ') && event.repeat)
    )
      return;
    const focusedTapButton =
      editor.tapping &&
      event.target instanceof Element &&
      event.target.closest('#timeline-tap-button') !== null;
    if (
      isKeyboardControl(event) &&
      !(focusedTapButton && (event.key === 'ArrowLeft' || event.key === 'ArrowRight'))
    )
      return;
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

  function playbackTarget() {
    return editor.tapping ? editor.tapTarget(playback.currentMs) : null;
  }

  function chooseDefaultSection(document: TimelineDoc): string | null {
    const position = playback.positionMs();
    return (
      document.sections.find((span) => span.start_ms <= position && position < span.end_ms)
        ?.section_id ??
      planSections[0]?.id ??
      null
    );
  }

  function currentContext() {
    const audioVersion = audio.data;
    const planVersion = planQuery.data;
    const lyricsVersion = lyricsQuery.data;
    if (
      !audioVersion ||
      !planVersion ||
      planVersion.kind !== 'plan' ||
      (audioVersion.lyrics_version_id && (!lyricsVersion || lyricsVersion.kind !== 'lyrics'))
    )
      return null;
    return timelineContext(
      audioVersion.duration_ms,
      planVersion.content.sections as PlanSection[],
      audioVersion.lyrics_version_id ? (lyricsVersion!.content.sections as LyricsSection[]) : null,
    );
  }

  function beginEditing(
    document: TimelineDoc,
    base: TimelineSummary | null,
    ctx = currentContext(),
  ) {
    if (!ctx || !links) return;
    editor.start(
      {
        ctx,
        links,
        base: base ? { id: base.id, versionNumber: base.version_number } : null,
        baseDoc: base ? document : null,
      },
      document,
      chooseDefaultSection(document),
    );
    useAsCurrent = true;
    saveError = '';
    saveInvalid = false;
    storedDraft = null;
  }

  function startEditing() {
    const ctx = currentContext();
    if (!ctx || !links || !shownSummary || !shownTimeline) return;
    beginEditing(shownDoc, shownSummary, ctx);
  }

  function createTimeline() {
    const ctx = currentContext();
    if (!ctx || !links || timelineRows.length > 0 || planSections.length === 0) return;
    beginEditing(seedFromPlan(ctx), null, ctx);
  }

  async function resumeDraft() {
    const record = timelineDraftStore.load(userId, audioId);
    const ctx = currentContext();
    if (!record || !ctx || !links) return;
    storedDraft = record;
    if (
      record.links.planVersionId !== links.planVersionId ||
      record.links.lyricsVersionId !== links.lyricsVersionId ||
      validateTimeline(record.doc, ctx).length > 0
    )
      return;
    const captured = sessions.capture();
    let base: TimelineSummary | null = null;
    let baseDoc: TimelineDoc | null = null;
    if (record.base) {
      try {
        const fetched = await qc.ensureQueryData(timelineQueryOptions(trackId, record.base.id));
        base = { id: fetched.id, version_number: fetched.version_number } as TimelineSummary;
        baseDoc = docFromWire(fetched.content);
      } catch (error) {
        if (!(error instanceof ApiRequestError) || error.error !== 'timeline_not_found') {
          const message = timelineError(error, m.studio_timeline_loading_error());
          if (message) addToast({ type: 'error', message });
          return;
        }
      }
    }
    if (!captured.active) return;
    editor.start(
      {
        ctx,
        links,
        base: base ? { id: base.id, versionNumber: base.version_number } : null,
        baseDoc,
      },
      record.doc,
      chooseDefaultSection(record.doc),
    );
    editor.adopt(record);
    storedDraft = null;
    saveError = '';
  }

  function chooseSection(sectionId: string, focusInspector = false) {
    editor.selectedId = sectionId;
    saveInvalid = false;
    saveError = '';
    if (focusInspector) {
      void tick().then(() => document.getElementById('section-inspector-heading')?.focus());
    }
  }

  function closeEditor() {
    if (saving) return;
    if (inspector && !inspector.commitTypedTime()) return;
    if (!autosave.storageAvailable && editor.dirty) {
      confirmDiscard = true;
      return;
    }
    autosave.persistNow();
    editor.close();
    saveError = '';
  }

  function discardEditor() {
    confirmDiscard = false;
    editor.discard();
    storedDraft = null;
    saveError = '';
    saveInvalid = false;
  }

  function startTapping() {
    if (!editor.doc || !editor.ctx || !editor.selectedId) return;
    const section = editor.doc.sections.find((span) => span.section_id === editor.selectedId);
    if (!section) return;
    const target = nextTapTarget(editor.doc, editor.ctx, editor.selectedId, section.start_ms, []);
    if (!target) return;
    editor.beginTapping();
    lastTapStartMs = null;
    playback.seek(Math.max(0, target.minMs - 2000));
    playback.play();
    void tick().then(() => document.getElementById('timeline-tap-button')?.focus());
  }

  function tapAtPlayhead() {
    const position = playback.positionMs();
    const target = editor.tapTarget(position);
    if (!target) return;
    lastTapStartMs = Math.max(target.minMs, Math.min(target.maxMs, Math.round(position)));
    editor.tap(position);
    saveError = '';
  }

  function undoLastTap() {
    if (!editor.doc || !editor.selectedId || !editor.canUndo) return;
    const before = editor.doc.lines.filter((line) => line.section_id === editor.selectedId);
    editor.undo();
    const after = editor.doc?.lines.filter((line) => line.section_id === editor.selectedId) ?? [];
    const afterIndices = new Set(after.map((line) => line.line_index));
    const removed = before.find((line) => !afterIndices.has(line.line_index));
    const seekTo = removed?.start_ms ?? lastTapStartMs;
    if (seekTo !== null && seekTo !== undefined) playback.seek(Math.max(0, seekTo - 2000));
    lastTapStartMs = null;
  }

  function stopTapping() {
    editor.endTapping();
    playback.pause();
  }

  async function replayTapSection() {
    if (!editor.doc || !editor.ctx || !editor.selectedId) return;
    const section = editor.doc.sections.find((span) => span.section_id === editor.selectedId);
    if (!section) return;
    const target = nextTapTarget(editor.doc, editor.ctx, editor.selectedId, section.start_ms, []);
    if (!target) return;
    playback.seek(Math.max(0, target.minMs - 2000));
    playback.play();
  }

  function requestDiscard() {
    if (!saving) confirmDiscard = true;
  }

  function showSaveError(message: string, capturedActive: boolean) {
    if (capturedActive) saveError = message;
    else if (message) addToast({ type: 'error', message });
  }

  async function save(): Promise<void> {
    if (saving || editor.tapping || audioGone || linksChanged) return;
    if (!inspector?.commitTypedTime()) return;
    if (saveInvalid || !editor.doc || !editor.dirty) return;
    editor.endDrag();
    const document = editor.doc;
    const parentId = editor.base?.id ?? null;
    const makeCurrent = useAsCurrent;
    const captured = sessions.capture();
    autosave.persistNow();
    saving = true;
    saveError = '';
    try {
      const result = await createTimelineMutation.mutateAsync({
        content: docToWire(document),
        parent_id: parentId,
        make_current: makeCurrent,
      });
      if (captured.active || editor.ownsStoredRecord()) {
        editor.rebase(
          { id: result.timeline.id, versionNumber: result.timeline.version_number },
          document,
        );
        autosave.persistNow();
      }
      const newer = captured.active && editor.dirty;
      const number = String(result.timeline.version_number);
      const message = newer
        ? m.studio_timeline_saved_newer({ number })
        : !result.created
          ? m.studio_timeline_save_replay({ number })
          : result.timeline.is_current
            ? m.studio_timeline_saved_current({ number })
            : m.studio_timeline_saved({ number });
      addToast({ type: 'success', message });
      if (!captured.active || newer) return;
      editor.close();
      storedDraft = null;
      showTimeline(result.timeline);
    } catch (error) {
      if (error instanceof ApiRequestError) {
        if (error.error === 'timeline_not_found' && parentId) {
          if (captured.active) baseMissing = true;
          else addToast({ type: 'info', message: m.studio_timeline_base_missing_body() });
          return;
        }
        if (error.error === 'timeline_unchanged') {
          const number = String(editor.base?.versionNumber ?? '');
          addToast({ type: 'info', message: m.studio_timeline_save_unchanged({ number }) });
          if (captured.active) editor.discard();
          return;
        }
        if (error.error === 'audio_version_not_found') {
          void qc.invalidateQueries({
            queryKey: studioKeys.audioVersion(trackId, audioId),
            exact: true,
          });
          showSaveError(m.studio_timeline_audio_gone(), captured.active);
          return;
        }
        if (error.error === 'document_invalid') {
          const detail = error.detail;
          const issues =
            detail &&
            typeof detail === 'object' &&
            'issues' in detail &&
            Array.isArray(detail.issues)
              ? detail.issues.flatMap((issue) =>
                  issue && typeof issue === 'object' && 'path' in issue && 'code' in issue
                    ? [{ path: String(issue.path), code: String(issue.code) }]
                    : [],
                )
              : [];
          console.debug('Timeline save validation failed.', issues);
        }
      }
      showSaveError(timelineError(error, m.studio_timeline_save_error()), captured.active);
    } finally {
      saving = false;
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
    const successMessage =
      timelineId === null ? m.studio_timeline_current_cleared() : m.studio_timeline_current_set();
    try {
      await setCurrentMutation.mutateAsync(requestTimelineId);
      if (!captured.active) {
        addToast({ type: 'info', message: successMessage });
        return;
      }
      addToast({
        type: 'success',
        message: successMessage,
      });
    } catch (error) {
      const message = timelineError(error);
      if (message) addToast({ type: 'error', message });
    }
  }

  async function deleteTimeline(timelineId: string): Promise<boolean> {
    const captured = sessions.capture();
    const requestTimelineId = timelineId;
    const wasShown = requestedVersionId === timelineId && shownSummary?.id === timelineId;
    if (wasShown) deletingShownTimelineId = timelineId;

    const returnToDefault = () => {
      if (!wasShown || !captured.active || requestedVersionId !== requestTimelineId) {
        if (
          requestedVersionId !== requestTimelineId &&
          deletingShownTimelineId === requestTimelineId
        ) {
          deletingShownTimelineId = null;
        }
        return;
      }
      void goto(studioTrackTimeline(projectId, trackId, audioId), {
        replaceState: true,
        keepFocus: true,
        noScroll: true,
      });
    };

    try {
      await deleteMutation.mutateAsync(requestTimelineId);
      returnToDefault();
      if (!captured.active) {
        addToast({ type: 'info', message: m.studio_timeline_deleted() });
        return true;
      }
      addToast({ type: 'success', message: m.studio_timeline_deleted() });
      return true;
    } catch (error) {
      if (error instanceof ApiRequestError && error.error === 'timeline_not_found') {
        returnToDefault();
        addToast({ type: 'info', message: m.studio_timeline_delete_missing() });
        return true;
      }
      if (wasShown) deletingShownTimelineId = null;
      const message = timelineError(error);
      if (message) addToast({ type: 'error', message });
      return false;
    }
  }

  function exportVersion(summary: TimelineSummary, format: TimelineFormat) {
    const timelineId = summary.id;
    const trackTitle = track.data?.title ?? 'timeline';
    const audioVersionNumber = audio.data?.version_number ?? 0;
    const timelineVersionNumber = summary.version_number;
    void exporter.start({
      timelineId,
      format,
      filename: timelineExportFilename(
        trackTitle,
        audioVersionNumber,
        timelineVersionNumber,
        format,
      ),
    });
  }

  function retryLinkedVersions() {
    if (audio.data?.plan_version_id) void planQuery.refetch();
    if (audio.data?.lyrics_version_id) void lyricsQuery.refetch();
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

  {#if audio.isPending && !audioGone}
    <h1 class="font-display text-2xl font-semibold text-text">{m.studio_timeline_title()}</h1>
    <p role="status" class="mt-4 text-sm text-text-muted">{m.common_loading()}</p>
  {:else if audio.isLoadingError || !audio.data}
    <h1 class="font-display text-2xl font-semibold text-text">{m.studio_timeline_title()}</h1>
    <div
      class="mt-4 max-w-xl rounded-xl border border-border bg-surface p-4"
      role={audioGone ? 'status' : 'alert'}
    >
      <p class="text-sm text-text">
        {audioGone ? m.studio_timeline_audio_gone() : m.studio_timeline_loading_error()}
      </p>
      <div class="mt-3 flex gap-4 text-sm">
        <a class="font-semibold text-accent underline" href={studioTrack(projectId, trackId)}
          >{m.studio_timeline_back_to_track()}</a
        >
        {#if !audioGone}<button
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
      <div class="flex flex-wrap items-center justify-between gap-3">
        {#if shownSummary || editor.active}<TimelineCoverage {coverage} {complete} />{/if}
        {#if timelinesQuery.data}
          <TimelineVersions
            mode="mobile"
            disabled={audioGone || editor.active}
            timelines={timelineRows}
            shownId={shownSummary?.id ?? ''}
            setCurrentPending={setCurrentMutation.isPending}
            deletePending={deleteMutation.isPending}
            exportPending={exporter.fetching}
            onshow={showTimeline}
            onsetcurrent={setCurrent}
            ondelete={deleteTimeline}
            onexport={(summary, format: TimelineFormat) => void exportVersion(summary, format)}
          />
        {/if}
      </div>
    </header>

    {#if audioGone}
      <div
        class="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning"
        role="status"
      >
        <span>{m.studio_timeline_audio_gone()}</span>
        <a class="font-semibold underline" href={studioTrack(projectId, trackId)}
          >{m.studio_timeline_back_to_track()}</a
        >
      </div>
    {:else if audio.isRefetchError && audio.data}
      <div
        class="mb-4 flex items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning"
        role="status"
      >
        <span>{m.studio_timeline_loading_error()}</span>
        <button type="button" class="font-semibold underline" onclick={retryAudio}
          >{m.common_retry()}</button
        >
      </div>
    {/if}

    <div class="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div class="min-w-0">
        {#if !audioGone && timelinesQuery.isRefetchError && timelinesQuery.data}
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
        {:else if !audioGone && timelinesQuery.isLoadingError && !timelinesQuery.data}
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
        {#if (audio.data?.plan_version_id && planQuery.isError) || (audio.data?.lyrics_version_id && lyricsQuery.isError)}
          <div
            class="mb-3 flex items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning"
            role="status"
          >
            <span>{m.studio_timeline_linked_version_error()}</span>
            <button type="button" class="font-semibold underline" onclick={retryLinkedVersions}
              >{m.common_retry()}</button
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

        {#if !editor.active && shownSummary && timelineQuery.isLoadingError && !timelineDeleted}
          <div class="rounded-xl border border-border bg-surface p-4" role="alert">
            <p class="text-sm text-text">{m.studio_timeline_loading_error()}</p>
            <button
              type="button"
              class="mt-3 text-sm font-semibold text-accent underline"
              onclick={() => void timelineQuery.refetch()}>{m.common_retry()}</button
            >
          </div>
        {:else if shownTimeline || editor.active}
          {#if storedDraft && !editor.active && contextReady}
            <TimelineDraftBanner
              draft={storedDraft}
              usable={storedDraftUsable}
              unusableMessage={m.studio_timeline_draft_unusable()}
              onresume={() => void resumeDraft()}
              ondiscard={() => {
                timelineDraftStore.remove(userId, audioId);
                storedDraft = null;
              }}
            />
          {/if}
          {#if editor.active && linksChanged}
            <div
              class="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning"
              role="status"
            >
              {m.studio_timeline_links_changed()}
            </div>
          {/if}
          {#if !editor.active && shownTimeline?.origin === 'aligner' && !shownSummary?.is_current}
            <SunoDraftBanner
              {coverage}
              complete={shownSummary?.is_complete ?? shownTimeline.is_complete}
              disabled={audioGone}
              pending={setCurrentMutation.isPending}
              onmakecurrent={() => void setCurrent(shownTimeline.id)}
            />
          {/if}
          {#if !editor.active && shownSummary && !storedDraft}
            <button
              type="button"
              data-plan-ready={String(planQuery.data?.kind === 'plan')}
              data-lyrics-ready={String(
                !audio.data.lyrics_version_id || lyricsQuery.data?.kind === 'lyrics',
              )}
              class="rounded-lg border border-border px-3 py-2 text-sm font-semibold disabled:opacity-50"
              aria-busy={planQuery.data?.kind !== 'plan' ||
                (Boolean(audio.data.lyrics_version_id) && lyricsQuery.data?.kind !== 'lyrics')}
              disabled={planQuery.data?.kind !== 'plan' ||
                (Boolean(audio.data.lyrics_version_id) && lyricsQuery.data?.kind !== 'lyrics')}
              onclick={startEditing}>{m.studio_timeline_edit()}</button
            >
          {/if}
          <div class="mt-4 flex min-w-0 flex-col gap-4">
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
              editing={editor.active && !editor.tapping
                ? {
                    selectedId: editor.selectedId,
                    onselect: (id) => chooseSection(id),
                    ondragstart: () => editor.beginDrag(),
                    ondrag: (ref, milliseconds) => editor.dragTo(ref, milliseconds),
                    ondragend: (keep) => (keep ? editor.endDrag() : editor.cancelDrag()),
                  }
                : undefined}
              onseek={(milliseconds) => playback.seek(milliseconds)}
              bind:zoom
              bind:follow
            />
            {#if editor.active && !editor.tapping}
              <TimelineEditToolbar
                title={editor.base
                  ? m.studio_timeline_editing({ number: String(editor.base.versionNumber) })
                  : m.studio_timeline_editing_new()}
                canFill={editor.canFill}
                canUndo={editor.canUndo}
                joined={editor.joined}
                onfill={() => editor.fillGaps()}
                onundo={() => editor.undo()}
                onjoinedchange={(joined) => (editor.joined = joined)}
              />
              {#if selectedSection && context}
                {#key editor.selectedId}
                  <SectionInspector
                    bind:this={inspector}
                    section={selectedSection}
                    sections={planSections}
                    span={selectedSpan}
                    {doc}
                    ctx={context}
                    joined={editor.joined}
                    positionMs={playback.positionMs()}
                    onmove={(edge, milliseconds) =>
                      editor.moveBoundary({ sectionId: selectedSection.id, edge }, milliseconds)}
                    onstart={() => editor.startSectionAt(selectedSection.id, playback.positionMs())}
                    ontap={startTapping}
                    onuntime={() => editor.untimeLines(selectedSection.id)}
                    oninvalidchange={(invalid) => (saveInvalid = invalid)}
                  />
                {/key}
              {/if}
            {/if}
            <TimelineLyricsList
              {groups}
              {sectionSpans}
              {lineSpans}
              currentMs={playback.currentMs}
              {follow}
              selectedSectionId={editor.active ? editor.selectedId : undefined}
              onselectsection={editor.active ? (id) => chooseSection(id, true) : undefined}
              nextLineKey={editor.tapping && editor.selectedId && tapTarget
                ? lineKey(editor.selectedId, tapTarget.lineIndex)
                : null}
              onseek={(milliseconds) => playback.seek(milliseconds)}
            />
            {#if editor.active && editor.tapping && selectedGroup}
              <TapAlongPanel
                target={tapTarget}
                lines={selectedGroup.lines}
                linesTimed={selectedGroup.lines.length}
                linesTotal={context?.lineCounts.get(selectedGroup.section.id) ?? 0}
                linesRemaining={tapLinesRemaining}
                canUndo={editor.canUndo}
                ontap={tapAtPlayhead}
                onundo={undoLastTap}
                onagain={() => void replayTapSection()}
                ondone={stopTapping}
              />
            {:else if editor.active}
              {#if saveError}<p
                  class="rounded-lg bg-danger/10 p-3 text-sm text-danger"
                  role="alert"
                >
                  {saveError}
                </p>{/if}
              <SaveBar
                status={saveStatus}
                disabled={saveDisabled}
                closeDisabled={saving}
                onclose={closeEditor}
                onsave={() => void save()}
              >
                <label class="flex items-center gap-2 text-xs text-text">
                  <input type="checkbox" bind:checked={useAsCurrent} />
                  {m.studio_timeline_use_current()}
                </label>
                <button
                  type="button"
                  class="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50"
                  disabled={saving}
                  onclick={requestDiscard}>{m.studio_editor_discard()}</button
                >
              </SaveBar>
            {/if}
          </div>
        {:else if timelineQuery.isPending && shownSummary}
          <p
            class="rounded-xl border border-border bg-surface p-4 text-sm text-text-muted"
            role="status"
          >
            {m.common_loading()}
          </p>
        {:else if timelinesQuery.isSuccess && timelineRows.length === 0}
          <section class="space-y-3 rounded-xl border border-dashed border-border p-4">
            <p class="text-sm text-text-muted">{m.studio_timeline_empty()}</p>
            {#if storedDraft && contextReady}
              <TimelineDraftBanner
                draft={storedDraft}
                usable={storedDraftUsable}
                unusableMessage={m.studio_timeline_draft_unusable()}
                onresume={() => void resumeDraft()}
                ondiscard={() => {
                  timelineDraftStore.remove(userId, audioId);
                  storedDraft = null;
                }}
              />
            {:else if !audio.data.plan_version_id}
              <p class="text-sm text-warning">{m.studio_timeline_needs_plan()}</p>
              <a
                class="text-sm font-semibold text-accent underline"
                href={studioTrack(projectId, trackId)}>{m.studio_timeline_back_to_track()}</a
              >
            {:else if contextReady && planSections.length === 0}
              <p class="text-sm text-text-muted">{m.studio_timeline_plan_empty()}</p>
            {:else}
              <button
                type="button"
                data-plan-ready={String(planQuery.data?.kind === 'plan')}
                data-lyrics-ready={String(
                  !audio.data.lyrics_version_id || lyricsQuery.data?.kind === 'lyrics',
                )}
                class="rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-bg disabled:opacity-50"
                aria-busy={planQuery.data?.kind !== 'plan' ||
                  (Boolean(audio.data.lyrics_version_id) && lyricsQuery.data?.kind !== 'lyrics')}
                disabled={planQuery.data?.kind !== 'plan' ||
                  (Boolean(audio.data.lyrics_version_id) && lyricsQuery.data?.kind !== 'lyrics')}
                onclick={createTimeline}>{m.studio_timeline_create()}</button
              >
              {#if audio.data.origin === 'suno' && audio.data.lyrics_version_id && audio.data.timeline_count === 0}
                <p class="text-sm text-text-muted">{m.studio_timeline_empty_suno()}</p>
              {/if}
            {/if}
          </section>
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
          mode="desktop"
          disabled={audioGone || editor.active}
          timelines={timelineRows}
          shownId={shownSummary?.id ?? ''}
          setCurrentPending={setCurrentMutation.isPending}
          deletePending={deleteMutation.isPending}
          exportPending={exporter.fetching}
          onshow={showTimeline}
          onsetcurrent={setCurrent}
          ondelete={deleteTimeline}
          onexport={(summary, format: TimelineFormat) => void exportVersion(summary, format)}
        />
      {/if}
    </div>
  {/if}
  {#if exporter.ready}
    <ConfirmDialog
      title={m.studio_timeline_export_ready()}
      message={m.studio_timeline_export_ready_help({ filename: exporter.ready.filename })}
      confirmLabel={m.common_save()}
      cancelLabel={m.common_cancel()}
      error={exporter.readyError ? m.studio_timeline_export_error() : undefined}
      onconfirm={() => void exporter.saveReady()}
      oncancel={() => exporter.discard()}
    />
  {/if}
  {#if confirmDiscard}
    <ConfirmDialog
      title={m.studio_timeline_discard_title()}
      message={m.studio_timeline_discard_body()}
      confirmLabel={m.studio_editor_discard()}
      cancelLabel={m.common_cancel()}
      tone="danger"
      onconfirm={discardEditor}
      oncancel={() => (confirmDiscard = false)}
    />
  {/if}
  {#if baseMissing}
    <ConfirmDialog
      title={m.studio_timeline_base_missing_title()}
      message={m.studio_timeline_base_missing_body()}
      confirmLabel={m.studio_save()}
      cancelLabel={m.common_cancel()}
      onconfirm={() => {
        editor.rebase(null, null);
        baseMissing = false;
        void save();
      }}
      oncancel={() => (baseMissing = false)}
    />
  {/if}
  {#if autosave.pendingLeave}
    <LeaveUnsavedSheet onstay={() => autosave.stay()} onleave={() => autosave.leave()} />
  {/if}
</main>
