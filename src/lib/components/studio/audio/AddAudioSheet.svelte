<script lang="ts">
  import { createMutation, useQueryClient } from '@tanstack/svelte-query';
  import { onMount, tick, untrack } from 'svelte';
  import Sheet from '$lib/components/shared/Sheet.svelte';
  import UploadAudioTab from './UploadAudioTab.svelte';
  import SunoAudioTab from './SunoAudioTab.svelte';
  import type { SunoState } from '$lib/queries/sunoLink';
  import type {
    SunoImportDeps,
    SunoImportFlow,
    SunoImportRequest,
    SunoImportOutcome,
  } from '$lib/studio/sunoImportFlow.svelte';
  import { sunoTimingStatusLine } from '$lib/integrations/sunoErrors';
  import { getAuthEpoch, isAuthEpochCurrent } from '$lib/stores/authLifecycle';
  import { uploadMedia } from '$lib/api/upload';
  import {
    attachAudioMutationOptions,
    setCurrentAudioMutationOptions,
    type TrackAudio,
  } from '$lib/queries/studioTrackAudio';
  import type { components } from '$lib/api/types';
  import type {
    AddAudioDeps,
    AddAudioFlow,
    AddAudioRequest,
  } from '$lib/studio/addAudioFlow.svelte';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { addToast } from '$lib/stores/toasts';
  import { audioUploadError } from '$lib/studio/audioUpload';
  import { audioActionError } from '$lib/studio/formErrors';
  import { invalidateAfterUpload } from '$lib/queries/library';
  import * as m from '$paraglide/messages';

  type TrackDetail = components['schemas']['TrackDetail'];

  let {
    trackId,
    projectId,
    track,
    flow,
    onclose,
    onadded,
    initialSource = 'upload',
    connection = 'off',
    connectionRefreshError = false,
    retryConnection = () => {},
    sunoFlow,
    sunoDeps,
    connectBlocked = () => false,
    connectWarning = () => m.suno_leave_unsaved(),
  }: {
    trackId: string;
    projectId: string;
    track: TrackDetail;
    flow: AddAudioFlow;
    onclose: () => void;
    onadded: (audio: TrackAudio) => void;
    initialSource?: 'upload' | 'suno';
    connection?: SunoState;
    connectionRefreshError?: boolean;
    retryConnection?: () => void;
    sunoFlow?: SunoImportFlow;
    sunoDeps?: () => SunoImportDeps;
    connectBlocked?: () => boolean;
    connectWarning?: () => string;
  } = $props();

  onMount(() => {
    if (!flow.busy && flow.phase !== 'attach_failed') flow.reset();
  });

  let activeSource = $state<'upload' | 'suno'>(
    untrack(() => (sunoFlow?.locked ? 'suno' : initialSource)),
  );
  let replayCount = $state(0);
  let sunoAvailable = $derived(
    connection !== 'off' && connection !== 'loading' && Boolean(sunoFlow && sunoDeps),
  );
  $effect(() => {
    if (!sunoAvailable && connection !== 'loading') activeSource = 'upload';
  });
  $effect(() => {
    if (sunoAvailable && sunoFlow?.phase === 'needs_credit') activeSource = 'suno';
  });

  async function tabKey(event: KeyboardEvent) {
    if (!sunoAvailable || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    activeSource =
      event.key === 'Home'
        ? 'upload'
        : event.key === 'End'
          ? 'suno'
          : activeSource === 'upload'
            ? 'suno'
            : 'upload';
    await tick();
    document.getElementById(`audio-tab-${activeSource}`)?.focus();
  }
  // Captured once when this sheet opens. An in-flight form never follows a later current-pair edit.
  const { linkSnapshot, planVersionNumber, lyricsVersionNumber, defaultMakeCurrent } = untrack(
    () => ({
      linkSnapshot: track.current_plan
        ? {
            planVersionId: track.current_plan.id,
            lyricsVersionId: track.current_lyrics?.id ?? null,
          }
        : null,
      planVersionNumber: track.current_plan?.version_number ?? null,
      lyricsVersionNumber: track.current_lyrics?.version_number ?? null,
      defaultMakeCurrent: track.current_audio == null,
    }),
  );
  const pageSession = componentSession();

  const queryClient = useQueryClient();
  const attachMutation = createMutation(() => attachAudioMutationOptions(queryClient, trackId));
  const currentMutation = createMutation(() =>
    setCurrentAudioMutationOptions(queryClient, projectId, trackId),
  );

  function deps(): AddAudioDeps {
    return {
      upload: async (file, signal) => {
        const uploaded = await uploadMedia(file, { signal });
        invalidateAfterUpload(queryClient);
        return uploaded;
      },
      attach: (body) => attachMutation.mutateAsync(body),
      setCurrent: (audioId) => currentMutation.mutateAsync(audioId),
    };
  }

  function acknowledgeDone() {
    if (flow.phase === 'done') flow.reset();
  }

  async function submit(request: AddAudioRequest): Promise<void> {
    const session = pageSession.capture();
    const audio = await flow.submit(request, deps());
    if (!session.active) {
      if (audio) {
        if (flow.error) addToast({ type: 'error', message: m.studio_audio_current_failed() });
        addToast({
          type: 'success',
          message: m.studio_audio_added({ number: String(audio.version_number) }),
        });
        acknowledgeDone();
      } else {
        const message =
          flow.phase === 'attach_failed'
            ? audioActionError(flow.error)
            : audioUploadError(flow.error);
        if (message) addToast({ type: 'error', message });
      }
      return;
    }
    if (!audio) return;
    if (flow.error) addToast({ type: 'error', message: m.studio_audio_current_failed() });
    addToast({
      type: 'success',
      message: m.studio_audio_added({ number: String(audio.version_number) }),
    });
    onadded(audio);
    acknowledgeDone();
    onclose();
  }

  async function retry(overrides?: { label: string | null }): Promise<void> {
    const session = pageSession.capture();
    const audio = await flow.retryAttach(deps(), overrides);
    if (!session.active) {
      if (audio) {
        if (flow.error) addToast({ type: 'error', message: m.studio_audio_current_failed() });
        addToast({
          type: 'success',
          message: m.studio_audio_added({ number: String(audio.version_number) }),
        });
        acknowledgeDone();
      } else {
        const message = audioActionError(flow.error);
        if (message) addToast({ type: 'error', message });
      }
      return;
    }
    if (!audio) return;
    if (flow.error) addToast({ type: 'error', message: m.studio_audio_current_failed() });
    addToast({
      type: 'success',
      message: m.studio_audio_added({ number: String(audio.version_number) }),
    });
    onadded(audio);
    acknowledgeDone();
    onclose();
  }
  async function handleSuno(action: () => Promise<SunoImportOutcome | null>): Promise<void> {
    if (!sunoFlow) return;
    const session = pageSession.capture();
    const authEpoch = getAuthEpoch();
    const title = sunoFlow.request?.trackTitle ?? track.title;
    const outcome = await action();
    if (!outcome) return;
    if (!isAuthEpochCurrent(authEpoch)) {
      sunoFlow.reset();
      return;
    }
    const { response, currentError } = outcome;
    const audio = response.result.audio;
    if (currentError) addToast({ type: 'error', message: m.studio_audio_current_failed() });
    if (response.status === 200) {
      if (session.active) replayCount += 1;
      addToast({
        type: 'info',
        message: m.suno_import_replay({ number: String(audio.version_number) }),
      });
    } else {
      const base = session.active
        ? m.suno_import_added({ number: String(audio.version_number) })
        : m.suno_import_added_titled({ title, number: String(audio.version_number) });
      const message = [
        base,
        sunoTimingStatusLine(response.result),
        response.result.reused_asset ? m.suno_import_reused() : null,
      ]
        .filter(Boolean)
        .join(' ');
      addToast({ type: 'success', message });
      if (session.active) {
        onadded(audio);
        onclose();
      }
    }
    sunoFlow.reset();
  }
  function submitSuno(request: SunoImportRequest): void {
    if (!sunoFlow || !sunoDeps) return;
    void handleSuno(() => sunoFlow!.start(request, sunoDeps!()));
  }
</script>

<Sheet ariaLabel={m.studio_audio_add_title()} {onclose}>
  <div class="space-y-4">
    <div class="flex items-center justify-between gap-3">
      <h2 class="font-display text-lg font-semibold text-text">{m.studio_audio_add_title()}</h2>
      <button
        type="button"
        class="rounded-lg px-3 py-2 text-sm text-text-muted hover:bg-surface-hover"
        onclick={onclose}
      >
        {m.common_close()}
      </button>
    </div>
    {#if sunoAvailable}
      <div role="tablist" aria-label={m.studio_audio_add_title()} class="flex gap-2">
        <button
          id="audio-tab-upload"
          type="button"
          role="tab"
          onkeydown={tabKey}
          aria-selected={activeSource === 'upload'}
          aria-controls="audio-panel-upload"
          tabindex={activeSource === 'upload' ? 0 : -1}
          onclick={() => (activeSource = 'upload')}>{m.studio_audio_source_upload()}</button
        >
        <button
          id="audio-tab-suno"
          type="button"
          role="tab"
          onkeydown={tabKey}
          aria-selected={activeSource === 'suno'}
          aria-controls="audio-panel-suno"
          tabindex={activeSource === 'suno' ? 0 : -1}
          onclick={() => (activeSource = 'suno')}>{m.studio_audio_source_suno()}</button
        >
      </div>
    {/if}
    <div
      role={sunoAvailable ? 'tabpanel' : undefined}
      id="audio-panel-upload"
      aria-labelledby={sunoAvailable ? 'audio-tab-upload' : undefined}
      hidden={activeSource !== 'upload'}
    >
      <UploadAudioTab
        {flow}
        {linkSnapshot}
        {planVersionNumber}
        {lyricsVersionNumber}
        {defaultMakeCurrent}
        onsubmit={submit}
        onretry={retry}
      />
    </div>
    {#if sunoAvailable && sunoFlow && sunoDeps}
      <div
        role="tabpanel"
        id="audio-panel-suno"
        aria-labelledby="audio-tab-suno"
        hidden={activeSource !== 'suno'}
      >
        <SunoAudioTab
          {projectId}
          {trackId}
          {track}
          {connection}
          {connectionRefreshError}
          {retryConnection}
          flow={sunoFlow}
          {connectBlocked}
          {connectWarning}
          {replayCount}
          onimport={submitSuno}
          onconfirmcredit={() => void handleSuno(() => sunoFlow!.confirmCredit(sunoDeps!()))}
          onretry={() => void handleSuno(() => sunoFlow!.retry(sunoDeps!()))}
        />
      </div>
    {/if}
  </div>
</Sheet>
