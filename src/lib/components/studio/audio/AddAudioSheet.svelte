<script lang="ts">
  import { createMutation, useQueryClient } from '@tanstack/svelte-query';
  import { onMount, untrack } from 'svelte';
  import Sheet from '$lib/components/shared/Sheet.svelte';
  import UploadAudioTab from './UploadAudioTab.svelte';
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
  }: {
    trackId: string;
    projectId: string;
    track: TrackDetail;
    flow: AddAudioFlow;
    onclose: () => void;
    onadded: (audio: TrackAudio) => void;
  } = $props();

  onMount(() => {
    if (!flow.busy && flow.phase !== 'attach_failed') flow.reset();
  });

  const SOURCES = [
    { id: 'upload', label: m.studio_audio_add(), component: UploadAudioTab },
  ] as const;
  let activeSource = $state<(typeof SOURCES)[number]['id']>('upload');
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
    {#if SOURCES.length > 1}
      <div role="tablist" aria-label={m.studio_audio_add_title()} class="flex gap-2">
        {#each SOURCES as source (source.id)}
          <button
            type="button"
            role="tab"
            aria-selected={activeSource === source.id}
            onclick={() => (activeSource = source.id)}
          >
            {source.label}
          </button>
        {/each}
      </div>
    {/if}
    {#each SOURCES as source (source.id)}
      {#if activeSource === source.id}
        {@const SourceComponent = source.component}
        <SourceComponent
          {flow}
          {linkSnapshot}
          {planVersionNumber}
          {lyricsVersionNumber}
          {defaultMakeCurrent}
          onsubmit={submit}
          onretry={retry}
        />
      {/if}
    {/each}
  </div>
</Sheet>
