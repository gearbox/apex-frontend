<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';
  import { page } from '$app/stores';
  import { afterNavigate, goto, replaceState } from '$app/navigation';
  import {
    createInfiniteQuery,
    createQuery,
    createMutation,
    useQueryClient,
  } from '@tanstack/svelte-query';
  import { trackQueryOptions, renameTrackMutationOptions } from '$lib/queries/studioTracks';
  import { artistQueryOptions } from '$lib/queries/studio';
  import { projectQueryOptions } from '$lib/queries/studioProjects';
  import { trackRunsInfiniteQueryOptions, studioRunsAvailable } from '$lib/queries/studioRuns';
  import { codePointLength } from '$lib/studio/text';
  import { STUDIO_LIMITS } from '$lib/studio/limits';
  import { studioProject, studioTrack, studioTrackEdit } from '$lib/studio/paths';
  import { ApiRequestError } from '$lib/api/errors';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { addToast } from '$lib/stores/toasts';
  import TrackDocumentView from '$lib/components/studio/TrackDocumentView.svelte';
  import SunoExportSheet from '$lib/components/studio/SunoExportSheet.svelte';
  import RunSheet from '$lib/components/studio/runs/RunSheet.svelte';
  import RunsPanel from '$lib/components/studio/runs/RunsPanel.svelte';
  import RunResultSheet from '$lib/components/studio/runs/RunResultSheet.svelte';
  import ReviseSelectionBar from '$lib/components/studio/runs/ReviseSelectionBar.svelte';
  import { studioTrackHistory, studioTrackImport } from '$lib/studio/paths';
  import {
    trackSaveError,
    validationIssues,
    fieldIssues,
    describedBy,
    issueId,
    issueMessage,
  } from '$lib/studio/formErrors';
  import * as m from '$paraglide/messages';
  import { currentUser } from '$lib/stores/auth';
  import { songDraftStore } from '$lib/studio/songDraftStore';
  import { formatRelativeDate } from '$lib/utils/format';
  import { getRunForms } from '$lib/studio/runForms.svelte';
  import type { RunBuildContext, RunKind, RunTargets, StudioRun } from '$lib/studio/runs';
  import type { VersionDetail } from '$lib/queries/studioVersions';
  import { isActiveRun } from '$lib/studio/runs';
  import { setVisibleTrack, clearVisibleTrack } from '$lib/stores/visibleTrack';
  import TrackAudioSection from '$lib/components/studio/audio/TrackAudioSection.svelte';
  import TrackReleasesSection from '$lib/components/studio/releases/TrackReleasesSection.svelte';
  import TrackReleaseKitSection from '$lib/components/studio/kit/TrackReleaseKitSection.svelte';
  type RunsState = 'off' | 'loading' | 'ready' | 'error';
  let id = $derived($page.params.trackId ?? '');
  let projectId = $derived($page.params.projectId ?? '');
  let userId = $derived($currentUser?.id ?? '');
  const track = createQuery(() => trackQueryOptions(id));
  const project = createQuery(() => projectQueryOptions(projectId));
  const artist = createQuery(() => ({
    ...artistQueryOptions(project.data?.artist_id ?? ''),
    enabled: Boolean(project.data?.artist_id),
  }));
  const qc = useQueryClient();
  const runsProbe = createInfiniteQuery(() => ({
    ...trackRunsInfiniteQueryOptions(qc, id),
    enabled: Boolean(track.data?.id),
  }));
  const rename = createMutation(() => renameTrackMutationOptions(qc, projectId));
  const pageSession = componentSession();
  let editing = $state(false);
  let title = $state('');
  let error = $state('');
  let renaming = $state(false);
  let titleInput = $state<HTMLInputElement | undefined>();
  let renameButton = $state<HTMLButtonElement | undefined>();
  let titleIssues = $derived(fieldIssues(validationIssues(rename.error), 'title'));
  let titleTooLong = $derived(codePointLength(title) > STUDIO_LIMITS.trackTitle);
  let plan = $derived(track.data?.current_plan?.content ?? null);
  let lyrics = $derived(track.data?.current_lyrics?.content ?? null);
  let knownVersions = $derived(
    [track.data?.current_plan, track.data?.current_lyrics].filter(
      (version): version is VersionDetail => version !== null && version !== undefined,
    ),
  );
  let forms = $derived(userId && id ? getRunForms(userId, id) : null);
  let runs = $derived(runsProbe.data?.pages.flatMap((page) => page.items) ?? []);
  let activeRun = $derived(runs.find((run) => isActiveRun(run)) ?? null);
  let startBlocked = $derived(Boolean(activeRun) || forms?.pending != null);
  let runsState = $derived<RunsState>(
    $studioRunsAvailable === false
      ? 'off'
      : runsProbe.data !== undefined
        ? 'ready'
        : runsProbe.isLoadingError
          ? 'error'
          : 'loading',
  );
  let runsAvailable = $derived(runsState === 'ready');
  let aiButton = $state<HTMLButtonElement>();
  let runSheetOpen = $state(false);
  let runKind = $state<RunKind>('plan');
  let composeHandled = $state<string | null>(null);
  let retryNotice = $state('');
  let reviseSelectionNotice = $state('');
  let runContext = $state<RunBuildContext>({ planVersionId: null, lyricsVersionId: null });
  let reviseSelection = $state<{
    lyricsVersionId: string;
    planVersionId: string | null;
    sections: Set<string>;
    lines: Map<string, Set<number>>;
  } | null>(null);
  let reviseSnapshot = $state<{ plan: typeof plan; lyrics: typeof lyrics } | null>(null);
  let revisedSelectionProp = $derived(
    reviseSelection
      ? {
          sections: reviseSelection.sections,
          lines: reviseSelection.lines,
          toggleSection,
          toggleLine,
        }
      : null,
  );
  let selectedSectionCount = $derived(reviseSelection?.sections.size ?? 0);
  let selectedLineCount = $derived(
    reviseSelection
      ? [...reviseSelection.lines.values()].reduce((count, lines) => count + lines.size, 0)
      : 0,
  );
  let documentPlan = $derived(reviseSelection ? (reviseSnapshot?.plan ?? plan) : plan);
  let documentLyrics = $derived(reviseSelection ? (reviseSnapshot?.lyrics ?? lyrics) : lyrics);
  let dismissedRunId = $state<string | null>(null);
  let selectedRunId = $derived.by(() => {
    const requestedRunId = $page.url.searchParams.get('run') ?? '';
    return requestedRunId && requestedRunId !== dismissedRunId ? requestedRunId : '';
  });
  afterNavigate(() => {
    dismissedRunId = null;
  });
  let exportOpen = $state(false);
  let localDraft = $state<{ savedAt: string } | null>(null);
  function readLocalDraft(): void {
    localDraft = userId && id ? songDraftStore.load(userId, id) : null;
  }
  $effect(() => {
    const currentId = id;
    const currentUserId = userId;
    if (currentId && currentUserId) readLocalDraft();
  });
  onMount(() => {
    const refresh = () => readLocalDraft();
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  });
  $effect(() => {
    const currentId = id;
    setVisibleTrack(currentId || null);
    return () => {
      if (currentId) clearVisibleTrack(currentId);
    };
  });
  $effect(() => {
    // Track routes can reuse the same component instance when their route params change.
    void id;
    reviseSelection = null;
    reviseSnapshot = null;
    runSheetOpen = false;
    composeHandled = null;
  });
  $effect(() => {
    if ($page.url.searchParams.get('compose') !== 'plan' || composeHandled === id) return;
    if (runsState === 'loading' || !track.data || !forms) return;
    composeHandled = id;
    if (runsState === 'ready' && !startBlocked) {
      openRunSheet('plan');
    } else if (runsState === 'ready') {
      addToast({ type: 'info', message: m.studio_run_compose_blocked() });
    } else {
      addToast({ type: 'info', message: m.studio_run_compose_unavailable() });
    }
    const url = new URL($page.url);
    url.searchParams.delete('compose');
    replaceState(url, $page.state);
  });
  $effect(() => {
    const loaded = track.data;
    if (loaded && loaded.library_project_id !== projectId) {
      void goto(studioTrack(loaded.library_project_id, id), { replaceState: true });
    }
  });
  async function startRename() {
    title = track.data?.title ?? '';
    error = '';
    if (!rename.isPending) rename.reset();
    editing = true;
    await tick();
    titleInput?.focus();
    titleInput?.select();
  }
  async function cancelRename() {
    editing = false;
    title = track.data?.title ?? '';
    error = '';
    if (!rename.isPending) rename.reset();
    await tick();
    renameButton?.focus();
  }
  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (!title.trim() || titleTooLong || renaming) return;
    const captured = pageSession.capture();
    const submittedTitle = title;
    renaming = true;
    try {
      await rename.mutateAsync({ id, title: submittedTitle.trim() });
      if (!captured.active) return;
      if (title === submittedTitle) await cancelRename();
    } catch (e) {
      if (!captured.active) {
        const message = trackSaveError(e);
        if (message) addToast({ type: 'error', message });
        return;
      }
      error = trackSaveError(e);
    } finally {
      renaming = false;
    }
  }

  function openRunSheet(kind: RunKind = 'plan', context?: RunBuildContext, notice = ''): void {
    if (startBlocked) return;
    runKind = kind;
    retryNotice = notice;
    reviseSelectionNotice = '';
    runContext = context ?? {
      planVersionId: track.data?.current_plan_version_id ?? null,
      lyricsVersionId: track.data?.current_lyrics_version_id ?? null,
    };
    if (kind === 'lyrics' && forms) {
      forms.lyrics.language =
        forms.lyrics.language ||
        track.data?.current_lyrics?.content.language ||
        artist.data?.default_language ||
        '';
    }
    runSheetOpen = true;
  }

  function startReviseSelection(): void {
    runSheetOpen = false;
    reviseSelectionNotice = '';
    if (runContext.targets && reviseSnapshot?.plan && reviseSnapshot.lyrics) {
      reviseSelection = {
        lyricsVersionId: runContext.lyricsVersionId ?? '',
        planVersionId: runContext.planVersionId,
        sections: new SvelteSet(runContext.targets.sections),
        lines: runContext.targets.lines.reduce((bySection, target) => {
          const selectedLines = bySection.get(target.section_id) ?? new SvelteSet<number>();
          selectedLines.add(target.line);
          bySection.set(target.section_id, selectedLines);
          return bySection;
        }, new SvelteMap<string, Set<number>>()),
      };
      return;
    }
    selectCurrentLyricsForRevision();
  }

  function selectCurrentLyricsForRevision(): boolean {
    reviseSelection = null;
    reviseSnapshot = null;
    const currentTrack = track.data;
    if (!currentTrack?.current_plan || !currentTrack.current_lyrics) return false;
    reviseSelection = {
      lyricsVersionId: currentTrack.current_lyrics.id,
      planVersionId: currentTrack.current_plan.id,
      sections: new SvelteSet(),
      lines: new SvelteMap(),
    };
    reviseSnapshot = {
      plan: currentTrack.current_plan.content,
      lyrics: currentTrack.current_lyrics.content,
    };
    return true;
  }

  function toggleSection(sectionId: string): void {
    if (!reviseSelection) return;
    const sections = new SvelteSet(reviseSelection.sections);
    const lines = new SvelteMap(reviseSelection.lines);
    if (sections.has(sectionId)) sections.delete(sectionId);
    else {
      sections.add(sectionId);
      lines.delete(sectionId);
    }
    reviseSelection = { ...reviseSelection, sections, lines };
  }

  function toggleLine(sectionId: string, line: number): void {
    if (!reviseSelection || reviseSelection.sections.has(sectionId)) return;
    const lines = new SvelteMap(reviseSelection.lines);
    const selected = new SvelteSet(lines.get(sectionId) ?? []);
    if (selected.has(line)) selected.delete(line);
    else selected.add(line);
    if (selected.size) lines.set(sectionId, selected);
    else lines.delete(sectionId);
    reviseSelection = { ...reviseSelection, lines };
  }

  async function cancelReviseSelection(): Promise<void> {
    reviseSelection = null;
    reviseSnapshot = null;
    reviseSelectionNotice = '';
    await tick();
    aiButton?.focus();
  }

  function handleWindowKeydown(event: KeyboardEvent): void {
    if (reviseSelection && event.key === 'Escape') {
      event.preventDefault();
      void cancelReviseSelection();
    }
  }

  function continueReviseSelection(): void {
    if (startBlocked) return;
    if (!reviseSelection || (!reviseSelection.sections.size && !selectedLineCount)) return;
    const targets: RunTargets = {
      sections: [...reviseSelection.sections],
      lines: [...reviseSelection.lines.entries()].flatMap(([section_id, lines]) =>
        [...lines].map((line) => ({ section_id, line })),
      ),
    };
    const context: RunBuildContext = {
      planVersionId: reviseSelection.planVersionId,
      lyricsVersionId: reviseSelection.lyricsVersionId,
      targets,
    };
    reviseSelection = null;
    reviseSelectionNotice = '';
    openRunSheet('revise_lyrics', context);
  }

  function retryRun(kind: RunKind, run: StudioRun): void {
    if (startBlocked) return;
    const body = forms?.restoreForRun(run) ?? null;
    if (body?.kind === 'lyrics') {
      openRunSheet(kind, { planVersionId: body.plan_version_id ?? null, lyricsVersionId: null });
    } else if (body?.kind === 'revise_lyrics') {
      openRunSheet(kind, {
        planVersionId: track.data?.current_plan_version_id ?? null,
        lyricsVersionId: body.lyrics_version_id ?? null,
        targets: body.targets as RunTargets,
      });
    } else if (body) {
      openRunSheet(kind);
    } else if (kind === 'revise_lyrics') {
      const notice = m.studio_run_retry_inputs_unavailable();
      retryNotice = '';
      reviseSelectionNotice = notice;
      if (!selectCurrentLyricsForRevision()) addToast({ type: 'info', message: notice });
    } else {
      openRunSheet(kind, undefined, m.studio_run_retry_inputs_unavailable());
    }
  }

  async function openRunResult(run: StudioRun): Promise<void> {
    dismissedRunId = null;
    const url = new URL($page.url);
    url.searchParams.set('run', run.id);
    await goto(url, { keepFocus: true, noScroll: true });
  }

  function clearRunParam(): void {
    if (!$page.url.searchParams.has('run')) return;
    const url = new URL($page.url);
    dismissedRunId = url.searchParams.get('run');
    url.searchParams.delete('run');
    replaceState(url, $page.state);
  }

  function acceptedRun(run: StudioRun): void {
    void tick().then(() => {
      const card = Array.from(document.querySelectorAll<HTMLElement>('[data-run-id]')).find(
        (element) => element.dataset.runId === run.id,
      );
      card?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  }

  function openLyricsForPlan(planId: string): void {
    if (startBlocked) return;
    clearRunParam();
    openRunSheet('lyrics', {
      planVersionId: planId,
      lyricsVersionId: track.data?.current_lyrics_version_id ?? null,
    });
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<section class="mx-auto max-w-3xl p-6">
  {#if track.isRefetchError}<p role="status" class="text-warning">
      {m.studio_refresh_error()}
      <button onclick={() => void track.refetch()}>{m.studio_retry()}</button>
    </p>{/if}
  {#if track.isPending}<p role="status">
      {m.common_loading()}
    </p>{:else if track.isLoadingError || !track.data}<div role="alert">
      {#if track.error instanceof ApiRequestError && track.error.status_code === 404}
        <h1 class="font-display text-2xl">{m.studio_track_not_found()}</h1>
        <a class="mt-3 inline-block text-accent" href={studioProject(projectId)}
          >{m.studio_back_to_project()}</a
        >
      {:else}
        <h1 class="font-display text-2xl">{m.studio_loading_error()}</h1>
        <button onclick={() => void track.refetch()}>{m.studio_retry()}</button>
      {/if}
    </div>{:else}
    {#if editing}<form class="flex flex-wrap items-center gap-2" onsubmit={save}>
        <h1 class="sr-only">{track.data.title}</h1>
        <label class="sr-only" for="track-title">{m.studio_rename()}</label><input
          bind:this={titleInput}
          id="track-title"
          class="rounded-lg border border-border bg-surface p-2"
          bind:value={title}
          oninput={() => {
            if (!rename.isPending) rename.reset();
            error = '';
          }}
          onkeydown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              void cancelRename();
            }
          }}
          aria-describedby={describedBy('track-title', titleIssues, [
            ...(titleTooLong ? ['track-title-too-long'] : []),
          ])}
          aria-invalid={titleTooLong || titleIssues.length > 0}
        /><button class="text-accent" disabled={titleTooLong || !title.trim() || renaming}
          >{m.studio_save()}</button
        >
        <button type="button" class="text-text-muted" onclick={() => void cancelRename()}
          >{m.common_cancel()}</button
        >
      </form>
      {#each titleIssues as issue, index (index)}<p id={issueId('track-title', index)} role="alert">
          {issueMessage(issue)}
        </p>{/each}
      {#if titleTooLong}<p role="alert" id="track-title-too-long">
          {m.studio_issue_too_long()}
        </p>{/if}
      {#if error}<p role="alert">{error}</p>{/if}{:else}<div class="flex items-center gap-4">
        <h1 class="font-display text-3xl">{track.data.title}</h1>
        <button bind:this={renameButton} class="text-accent" onclick={() => void startRename()}
          >{m.studio_rename()}</button
        >
      </div>{/if}
    <nav
      aria-label={m.studio_track_actions({ title: track.data.title })}
      class="mt-5 flex flex-wrap gap-2"
    >
      <a class="rounded-lg border border-border px-3 py-2" href={studioTrackEdit(projectId, id)}>
        {plan ? m.studio_editor_edit() : m.studio_editor_write_song()}
      </a>
      <button
        class="rounded-lg border border-border px-3 py-2 disabled:cursor-not-allowed disabled:opacity-50"
        disabled={!plan}
        title={!plan ? m.studio_export_plan_required() : undefined}
        onclick={() => (exportOpen = true)}>{m.studio_export()}</button
      >
      <a class="rounded-lg border border-border px-3 py-2" href={studioTrackImport(projectId, id)}
        >{m.studio_import_from_suno()}</a
      >
      <a class="rounded-lg border border-border px-3 py-2" href={studioTrackHistory(projectId, id)}
        >{m.studio_history()}</a
      >
      {#if runsAvailable && forms}
        <button
          bind:this={aiButton}
          type="button"
          class="rounded-lg border border-accent px-3 py-2 font-semibold text-accent disabled:cursor-not-allowed disabled:opacity-50"
          disabled={startBlocked}
          title={startBlocked ? m.studio_run_in_progress() : undefined}
          onclick={() => openRunSheet('plan')}>{m.studio_run_ai_button()}</button
        >
      {/if}
    </nav>
    {#if runsAvailable && activeRun}
      <p class="mt-2 text-sm text-text-muted">{m.studio_run_in_progress()}</p>
    {/if}
    {#if localDraft}
      <aside
        class="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4"
        aria-label={m.studio_editor_restore_banner()}
      >
        <p class="text-sm">
          {m.studio_editor_unsaved_banner({ time: formatRelativeDate(localDraft.savedAt) })}
        </p>
        <div class="flex gap-3">
          <a
            class="rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-bg"
            href={studioTrackEdit(projectId, id)}>{m.studio_editor_continue()}</a
          >
          <button
            type="button"
            class="rounded-lg border border-border px-3 py-2 text-sm"
            onclick={() => {
              songDraftStore.remove(userId, id);
              localDraft = null;
            }}>{m.studio_editor_discard()}</button
          >
        </div>
      </aside>
    {/if}
    {#key id}
      {#if track.data && userId}
        {#key userId}
          <TrackAudioSection
            projectId={track.data.library_project_id}
            trackId={id}
            track={track.data}
            {userId}
          />
          <TrackReleaseKitSection
            projectId={track.data.library_project_id}
            track={track.data}
            projectHasArtwork={project.data?.artwork != null}
            refreshError={track.isRefetchError}
            onretry={() => void track.refetch()}
          />
          <TrackReleasesSection trackId={id} track={track.data} />
        {/key}
      {/if}
    {/key}
    {#if !plan}
      <p class="mt-8 text-text-muted">
        {m.studio_no_plan()} ·
        <a class="text-accent underline" href={studioTrackImport(projectId, id)}
          >{m.studio_import_from_suno()}</a
        >
      </p>
    {:else}
      <div class="mt-8">
        <TrackDocumentView
          plan={documentPlan}
          lyrics={documentLyrics}
          selection={revisedSelectionProp}
        />
      </div>
    {/if}
    {#if reviseSelection}
      <ReviseSelectionBar
        sectionCount={selectedSectionCount}
        lineCount={selectedLineCount}
        blocked={startBlocked}
        notice={reviseSelectionNotice}
        oncancel={cancelReviseSelection}
        oncontinue={continueReviseSelection}
      />
    {/if}
    {#if runsState !== 'off'}
      <RunsPanel trackId={id} {startBlocked} onview={openRunResult} onretry={retryRun} />
    {/if}
    {#if exportOpen}
      <SunoExportSheet trackId={id} onclose={() => (exportOpen = false)} />
    {/if}
    {#if runSheetOpen && forms}
      <RunSheet
        bind:kind={runKind}
        trackId={id}
        trackTitle={track.data.title}
        {projectId}
        artistId={project.data?.artist_id ?? null}
        context={runContext}
        currentLyricsVersionId={track.data.current_lyrics_version_id}
        {knownVersions}
        {forms}
        notice={retryNotice}
        onclose={() => (runSheetOpen = false)}
        onrevise={startReviseSelection}
        onsuccess={acceptedRun}
      />
    {/if}
    {#if selectedRunId}
      {#if forms}
        {#key selectedRunId}
          <RunResultSheet
            runId={selectedRunId}
            {projectId}
            trackId={id}
            artistId={project.data?.artist_id ?? null}
            {forms}
            {startBlocked}
            currentPlanVersionId={track.data?.current_plan_version_id ?? null}
            currentLyricsVersionId={track.data?.current_lyrics_version_id ?? null}
            onclose={clearRunParam}
            onunavailable={clearRunParam}
            onwriteLyrics={openLyricsForPlan}
          />
        {/key}
      {/if}
    {/if}
  {/if}
</section>
