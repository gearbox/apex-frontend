<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
  import type { components } from '$lib/api/types';
  import { getAddAudioFlow } from '$lib/studio/addAudioFlow.svelte';
  import { getSunoDownloadFlow, type SunoDownloadDeps } from '$lib/studio/sunoDownloadFlow.svelte';
  import {
    getSunoGenerateForm,
    type GenerateOpenSnapshot,
  } from '$lib/studio/sunoGenerateForm.svelte';
  import { optionsFromPlan } from '$lib/studio/sunoOptions';
  import {
    sunoConnectionQueryOptions,
    sunoState,
    importSunoSongMutationOptions,
    sunoKeys,
  } from '$lib/queries/sunoLink';
  import {
    dismissSunoSongMutationOptions,
    keepSunoSongMutationOptions,
    submitSunoGenerationMutationOptions,
    sunoAccountQueryOptions,
    sunoGenerationAccountEnabled,
    sunoGenerationState,
    retrySunoStatus,
    sunoStatusError,
    type SunoGenerationCreate,
  } from '$lib/queries/sunoGeneration';
  import { projectQueryOptions } from '$lib/queries/studioProjects';
  import { artistQueryOptions } from '$lib/queries/studio';
  import { setCurrentAudioMutationOptions, type TrackAudio } from '$lib/queries/studioTrackAudio';
  import { takeSunoReopen } from '$lib/integrations/sunoReturn';
  import { isAppDirty } from '$lib/services/appDirty';
  import { StaleSessionError } from '$lib/api/client';
  import { getAuthEpoch, isAuthEpochCurrent } from '$lib/stores/authLifecycle';
  import { studioTrack } from '$lib/studio/paths';
  import { artistProfile } from '$lib/studio/paths';
  import TrackAudioPanel from './TrackAudioPanel.svelte';
  import AddAudioSheet from './AddAudioSheet.svelte';
  import SunoSongsPanel from './SunoSongsPanel.svelte';
  import SunoExportSheet from '../SunoExportSheet.svelte';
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
  const project = createQuery(() => projectQueryOptions(projectId));
  let artistId = $derived(project.data?.artist_id ?? '');
  const artist = createQuery(() => ({
    ...artistQueryOptions(artistId),
    enabled: Boolean(artistId),
  }));
  let connectionState = $derived(sunoState(connection));
  let artistKnown = $derived(project.isSuccess && (!project.data?.artist_id || artist.isSuccess));
  let artistError = $derived(project.isError || artist.isError);
  const account = createQuery(() =>
    sunoAccountQueryOptions(sunoGenerationAccountEnabled(connectionState)),
  );
  let generationState = $derived(sunoGenerationState(connectionState, connection.data, account));

  const importMutation = createMutation(() =>
    importSunoSongMutationOptions(qc, projectId, trackId),
  );
  const keepMutation = createMutation(() => keepSunoSongMutationOptions(qc, projectId, trackId));
  const submitGenerationMutation = createMutation(() =>
    submitSunoGenerationMutationOptions(qc, trackId),
  );
  const dismissMutation = createMutation(() => dismissSunoSongMutationOptions(qc, trackId));
  const currentMutation = createMutation(() =>
    setCurrentAudioMutationOptions(qc, projectId, trackId),
  );
  const sunoFlow = untrack(() => getSunoDownloadFlow(userId, trackId));
  const generateForm = untrack(() => getSunoGenerateForm(userId, trackId));
  const uploadFlow = untrack(() => getAddAudioFlow(userId, trackId));
  let addAudioOpen = $state(false);
  let initialSource = $state<'upload' | 'suno' | 'generate'>('upload');
  let initialPicker = $state(false);
  let generateSnapshot = $state<GenerateOpenSnapshot>();
  let exportPair = $state<{ plan?: string; lyrics?: string } | null>(null);
  let addedAudioId = $state<string | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let destroyed = false;
  let sessionDismissPending = $derived(dismissMutation.isPending);

  $effect(() => {
    const snapshot = generateSnapshot;
    if (!snapshot || snapshot.artistVoiceId !== undefined || !artistKnown) return;
    generateSnapshot = {
      ...snapshot,
      artistVoiceId: artist.data?.suno_voice_id ?? null,
    };
  });

  function openAudio(
    source: 'upload' | 'suno' | 'generate',
    options: { voicePicker?: boolean } = {},
  ) {
    initialSource = source;
    initialPicker = options.voicePicker === true;
    const currentPlan = track.current_plan;
    generateSnapshot = untrack(() => ({
      pair: currentPlan
        ? {
            planVersionId: currentPlan.id,
            lyricsVersionId: track.current_lyrics?.id ?? null,
          }
        : null,
      planVersionNumber: currentPlan?.version_number ?? null,
      lyricsVersionNumber: track.current_lyrics?.version_number ?? null,
      instrumental: currentPlan?.content.instrumental ?? false,
      planOptions: optionsFromPlan(currentPlan?.content.suno),
      artistVoiceId: artistKnown ? (artist.data?.suno_voice_id ?? null) : undefined,
    }));
    addAudioOpen = true;
  }

  async function retryArtist() {
    const result = await project.refetch();
    if (result.data?.artist_id) await artist.refetch();
  }

  function sunoDeps(): SunoDownloadDeps {
    const epoch = getAuthEpoch();
    return {
      importSong: (body) =>
        isAuthEpochCurrent(epoch)
          ? importMutation.mutateAsync(body)
          : Promise.reject(new StaleSessionError()),
      keepSong: (songId, body) =>
        isAuthEpochCurrent(epoch)
          ? keepMutation.mutateAsync({ songId, body })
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
  async function submitGeneration(input: { key: string; body: SunoGenerationCreate }) {
    const epoch = getAuthEpoch();
    if (!isAuthEpochCurrent(epoch)) throw new StaleSessionError();
    return submitGenerationMutation.mutateAsync(input);
  }
  async function dismissSong(songId: string) {
    const epoch = getAuthEpoch();
    if (!isAuthEpochCurrent(epoch)) throw new StaleSessionError();
    return dismissMutation.mutateAsync(songId);
  }
  function requireGenerateScope() {
    void Promise.all([
      qc.invalidateQueries({ queryKey: sunoKeys.connection() }),
      qc.invalidateQueries({ queryKey: sunoKeys.account() }),
    ]);
  }
  onMount(() => {
    const reopen = takeSunoReopen(studioTrack(projectId, trackId));
    if (reopen === 'suno' || reopen === 'generate') openAudio(reopen);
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
  onadd={() => openAudio('upload')}
  {addedAudioId}
/>
{#if generationState !== 'off'}
  <SunoSongsPanel
    {projectId}
    {trackId}
    {track}
    {generationState}
    {account}
    submitPending={submitGenerationMutation.isPending}
    downloadFlow={sunoFlow}
    downloadDeps={sunoDeps}
    {dismissSong}
    artistProfileHref={project.data?.artist_id ? artistProfile(project.data.artist_id) : null}
    ongenerate={(options) => openAudio('generate', options)}
    onadded={noteAdded}
    dismissPending={sessionDismissPending}
  />
{/if}
{#if addAudioOpen}
  <AddAudioSheet
    {projectId}
    {trackId}
    {track}
    {userId}
    flow={uploadFlow}
    {initialSource}
    {initialPicker}
    connection={connectionState}
    statusError={sunoStatusError(connection, account)}
    onretrystatus={() => void retrySunoStatus(connection, account)}
    connectionRefreshError={connection.isRefetchError}
    retryConnection={() => void connection.refetch()}
    {sunoFlow}
    {sunoDeps}
    {generationState}
    {account}
    {artistError}
    {retryArtist}
    {generateForm}
    {generateSnapshot}
    {submitGeneration}
    onexport={(pair) => {
      exportPair = pair
        ? { plan: pair.planVersionId, lyrics: pair.lyricsVersionId ?? undefined }
        : {};
    }}
    onscoperequired={requireGenerateScope}
    connectBlocked={() => isAppDirty() || uploadFlow.busy}
    connectWarning={() => (uploadFlow.busy ? m.suno_leave_upload() : m.suno_leave_unsaved())}
    onclose={() => (addAudioOpen = false)}
    onadded={noteAdded}
  />
{/if}
{#if exportPair !== null}
  <SunoExportSheet {trackId} pair={exportPair} onclose={() => (exportPair = null)} />
{/if}
