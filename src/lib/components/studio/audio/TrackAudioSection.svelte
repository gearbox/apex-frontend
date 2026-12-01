<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
  import type { components } from '$lib/api/types';
  import { getAddAudioFlow } from '$lib/studio/addAudioFlow.svelte';
  import { getSunoImportFlow, type SunoImportDeps } from '$lib/studio/sunoImportFlow.svelte';
  import {
    sunoConnectionQueryOptions,
    sunoState,
    importSunoSongMutationOptions,
  } from '$lib/queries/sunoLink';
  import { setCurrentAudioMutationOptions, type TrackAudio } from '$lib/queries/studioTrackAudio';
  import { takeSunoReopen } from '$lib/integrations/sunoReturn';
  import { isAppDirty } from '$lib/services/appDirty';
  import { StaleSessionError } from '$lib/api/client';
  import { getAuthEpoch, isAuthEpochCurrent } from '$lib/stores/authLifecycle';
  import { studioTrack } from '$lib/studio/paths';
  import TrackAudioPanel from './TrackAudioPanel.svelte';
  import AddAudioSheet from './AddAudioSheet.svelte';
  import * as m from '$paraglide/messages';
  let {
    projectId,
    trackId,
    track,
    userId,
  }: {
    projectId: string;
    trackId: string;
    track: components['schemas']['TrackDetail'];
    userId: string;
  } = $props();
  const qc = useQueryClient();
  const connection = createQuery(() => sunoConnectionQueryOptions());
  let connectionState = $derived(sunoState(connection));
  const importMutation = createMutation(() =>
    importSunoSongMutationOptions(qc, projectId, trackId),
  );
  const currentMutation = createMutation(() =>
    setCurrentAudioMutationOptions(qc, projectId, trackId),
  );
  const sunoFlow = untrack(() => getSunoImportFlow(userId, trackId));
  const uploadFlow = untrack(() => getAddAudioFlow(userId, trackId));
  let addAudioOpen = $state(false);
  let initialSource = $state<'upload' | 'suno'>('upload');
  let addedAudioId = $state<string | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let destroyed = false;
  function sunoDeps(): SunoImportDeps {
    const epoch = getAuthEpoch();
    return {
      importSong: (body) =>
        isAuthEpochCurrent(epoch)
          ? importMutation.mutateAsync(body)
          : Promise.reject(new StaleSessionError()),
      setCurrent: (id) =>
        isAuthEpochCurrent(epoch)
          ? currentMutation.mutateAsync(id)
          : Promise.reject(new StaleSessionError()),
      wait: (ms, signal) =>
        new Promise((resolve, reject) => {
          if (signal.aborted || destroyed || !isAuthEpochCurrent(epoch)) {
            reject(new DOMException('Stopped', 'AbortError'));
            return;
          }
          const timeout = setTimeout(() => {
            signal.removeEventListener('abort', abort);
            resolve();
          }, ms);
          function abort() {
            clearTimeout(timeout);
            reject(new DOMException('Stopped', 'AbortError'));
          }
          signal.addEventListener('abort', abort, { once: true });
        }),
    };
  }
  function noteAdded(audio: TrackAudio) {
    addedAudioId = audio.id;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => (addedAudioId = null), 2000);
  }
  onMount(() => {
    if (takeSunoReopen(studioTrack(projectId, trackId))) {
      initialSource = 'suno';
      addAudioOpen = true;
    }
  });
  onDestroy(() => {
    destroyed = true;
    sunoFlow.stopWaiting();
    if (timer) clearTimeout(timer);
  });
</script>

<TrackAudioPanel
  {projectId}
  {trackId}
  {track}
  sunoState={connectionState}
  onadd={() => {
    initialSource = 'upload';
    addAudioOpen = true;
  }}
  {addedAudioId}
/>
{#if addAudioOpen}<AddAudioSheet
    {projectId}
    {trackId}
    {track}
    flow={uploadFlow}
    {initialSource}
    connection={connectionState}
    connectionRefreshError={connection.isRefetchError}
    retryConnection={() => void connection.refetch()}
    {sunoFlow}
    {sunoDeps}
    connectBlocked={() => isAppDirty() || uploadFlow.busy}
    connectWarning={() => (uploadFlow.busy ? m.suno_leave_upload() : m.suno_leave_unsaved())}
    onclose={() => (addAudioOpen = false)}
    onadded={noteAdded}
  />{/if}
