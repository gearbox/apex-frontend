import type { QueryClient } from '@tanstack/svelte-query';
import { get } from 'svelte/store';
import type { components } from '$lib/api/types';
import {
  activityStore,
  type ActivityAddResult,
  type ActivityStore,
} from '$lib/activity/activityStore';
import { trackQueryOptions } from '$lib/queries/studioTracks';
import { cachedGeneration } from '$lib/queries/sunoGeneration';
import { studioKeys } from '$lib/queries/studio';
import { addToast } from '$lib/stores/toasts';
import { visibleTrack } from '$lib/stores/visibleTrack';
import { getCurrentUser } from '$lib/stores/auth';
import { studioTrack } from '$lib/studio/paths';
import { sunoGenerationFailureMessage } from '$lib/integrations/sunoGenerationErrors';
import type { FinishedSunoGeneration } from '$lib/studio/sunoGenerationTransitions';
import * as m from '$paraglide/messages';

interface SunoGenerationAnnouncerDependencies {
  activity: ActivityStore;
  toast: typeof addToast;
  userId: string | null;
  visibleTrack: () => string | null;
  resolveTrack: (trackId: string) => Promise<{ projectId: string; trackTitle: string } | null>;
  isSessionCurrent: () => boolean;
  cachedVoiceSource?: (
    generationId: string,
    trackId: string,
  ) => components['schemas']['SunoGenerationOut']['voice_source'] | undefined;
}

export async function announceTerminalSunoGeneration(
  generation: FinishedSunoGeneration,
  deps: SunoGenerationAnnouncerDependencies,
): Promise<void> {
  if (generation.status !== 'succeeded' && generation.status !== 'failed') return;
  if (!deps.userId) return;
  const voiceSource = deps.cachedVoiceSource?.(generation.id, generation.track_id);
  let resolved: { projectId: string; trackTitle: string } | null = null;
  try {
    resolved = await deps.resolveTrack(generation.track_id);
  } catch {
    // The Activity row remains useful even when its link cannot be resolved.
  }
  if (!deps.isSessionCurrent()) return;
  const isVisible = deps.visibleTrack() === generation.track_id;
  const entry = {
    id: `suno_generation:${generation.id}`,
    kind: 'suno_generation' as const,
    at: new Date().toISOString(),
    read: isVisible,
    generationId: generation.id,
    status: generation.status,
    readySongs: generation.songs.filter((song) => song.status === 'complete').length,
    trackId: generation.track_id,
    projectId: resolved?.projectId ?? '',
    trackTitle: resolved?.trackTitle ?? m.suno_generation_unknown_track(),
  };
  const result: ActivityAddResult = deps.activity.add(deps.userId, entry);
  if (result === 'duplicate' || isVisible) return;
  const href = resolved?.projectId
    ? `${studioTrack(resolved.projectId, generation.track_id)}?suno_generation=${encodeURIComponent(generation.id)}`
    : undefined;
  if (generation.status === 'succeeded') {
    deps.toast({
      type: 'success',
      message: m.activity_suno_toast_ready({ track: entry.trackTitle }),
      ...(href ? { action: { label: m.activity_suno_open(), href } } : {}),
    });
  } else {
    deps.toast({
      type: 'error',
      message: sunoGenerationFailureMessage({
        error_code: generation.error_code,
        detail: generation.detail,
        voice_source: voiceSource,
      }),
      ...(href ? { action: { label: m.activity_suno_open(), href } } : {}),
    });
  }
}

export function announceSunoGenerationForApp(
  generation: FinishedSunoGeneration,
  queryClient: QueryClient,
  userId: string | null,
): Promise<void> {
  return announceTerminalSunoGeneration(generation, {
    activity: activityStore,
    toast: addToast,
    userId,
    visibleTrack: () =>
      typeof document !== 'undefined' && document.visibilityState === 'visible'
        ? get(visibleTrack)
        : null,
    resolveTrack: async (trackId) => {
      const cached = queryClient.getQueryData<components['schemas']['TrackDetail']>(
        studioKeys.track(trackId),
      );
      const track = cached ?? (await queryClient.fetchQuery(trackQueryOptions(trackId)));
      if (!track) return null;
      return { projectId: track.library_project_id, trackTitle: track.title };
    },
    isSessionCurrent: () => getCurrentUser()?.id === userId,
    cachedVoiceSource: (id, trackId) => cachedGeneration(queryClient, id, trackId)?.voice_source,
  });
}
