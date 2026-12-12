import type { QueryClient } from '@tanstack/svelte-query';
import { get } from 'svelte/store';
import type { components } from '$lib/api/types';
import {
  activityStore,
  type ActivityAddResult,
  type ActivityStore,
} from '$lib/activity/activityStore';
import { trackQueryOptions } from '$lib/queries/studioTracks';
import { studioKeys } from '$lib/queries/studio';
import { addToast } from '$lib/stores/toasts';
import { visibleTrack } from '$lib/stores/visibleTrack';
import { getCurrentUser } from '$lib/stores/auth';
import { consumeCancelledHere } from '$lib/queries/studioRuns';
import { studioTrack } from '$lib/studio/paths';
import { runKindLabel } from '$lib/studio/runs';
import type { FinishedRun } from '$lib/studio/runTransitions';
import * as m from '$paraglide/messages';

interface RunAnnouncerDependencies {
  activity: ActivityStore;
  toast: typeof addToast;
  userId: string | null;
  visibleTrack: () => string | null;
  resolveTrack: (trackId: string) => Promise<{ projectId: string; trackTitle: string } | null>;
  /** Whether `userId` is still the signed-in user. */
  isSessionCurrent: () => boolean;
  wasCancelledHere?: (runId: string) => boolean;
}

/**
 * Announces terminal runs once per device while Activity persists (dedupe shared across tabs),
 * and once per tab when it cannot persist.
 */
export async function announceTerminalRun(
  run: FinishedRun,
  deps: RunAnnouncerDependencies,
): Promise<void> {
  if (run.kind === 'storyboard' || run.kind === 'shot_prompt') return;
  if (run.status !== 'succeeded' && run.status !== 'failed' && run.status !== 'cancelled') return;
  if (!deps.userId) return;
  let resolved: { projectId: string; trackTitle: string } | null = null;
  try {
    resolved = await deps.resolveTrack(run.track_id);
  } catch {
    // The activity entry remains useful, but cannot safely link without project metadata.
  }
  // The lookup can outlast a sign-out. Nothing is written or shown for a user who has left.
  if (!deps.isSessionCurrent()) return;
  const localCancel = run.status === 'cancelled' && (deps.wasCancelledHere?.(run.id) ?? false);
  const isVisible = deps.visibleTrack() === run.track_id;
  const entry = {
    id: `studio_run:${run.id}`,
    kind: 'studio_run' as const,
    at: run.finished_at ?? new Date().toISOString(),
    read: localCancel || isVisible,
    runId: run.id,
    runKind: run.kind,
    status: run.status,
    trackId: run.track_id,
    projectId: resolved?.projectId ?? '',
    trackTitle: resolved?.trackTitle ?? m.studio_run_unknown_track(),
  };
  const result: ActivityAddResult = deps.activity.add(deps.userId, entry);
  if (result === 'duplicate' || isVisible || localCancel) return;

  const kind = runKindLabel(run.kind);
  const trackTitle = entry.trackTitle;
  const message =
    run.status === 'succeeded'
      ? m.studio_run_toast_ready({ kind, track: trackTitle })
      : run.status === 'failed'
        ? m.studio_run_toast_failed({ kind, track: trackTitle })
        : m.studio_run_toast_cancelled({ kind, track: trackTitle });
  const href = resolved?.projectId
    ? `${studioTrack(resolved.projectId, run.track_id)}?run=${encodeURIComponent(run.id)}`
    : undefined;
  deps.toast({
    type: run.status === 'failed' ? 'error' : 'success',
    message,
    ...(href ? { action: { label: m.studio_run_view_result(), href } } : {}),
  });
}

export function announceRunForApp(
  run: FinishedRun,
  queryClient: QueryClient,
  userId: string | null,
): Promise<void> {
  return announceTerminalRun(run, {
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
    wasCancelledHere: consumeCancelledHere,
  });
}
