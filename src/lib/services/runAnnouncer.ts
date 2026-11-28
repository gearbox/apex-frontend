import type { QueryClient } from '@tanstack/svelte-query';
import { get } from 'svelte/store';
import type { components } from '$lib/api/types';
import { activityStore, type ActivityStore } from '$lib/activity/activityStore';
import { trackQueryOptions } from '$lib/queries/studioTracks';
import { studioKeys } from '$lib/queries/studio';
import { addToast } from '$lib/stores/toasts';
import { visibleTrack } from '$lib/stores/visibleTrack';
import { getCurrentUser } from '$lib/stores/auth';
import { consumeCancelledHere } from '$lib/queries/studioRuns';
import { studioTrack } from '$lib/studio/paths';
import { runKindLabel, type StudioRun } from '$lib/studio/runs';
import * as m from '$paraglide/messages';

type TerminalRun = Pick<StudioRun, 'id' | 'track_id' | 'kind' | 'status'>;

interface RunAnnouncerDependencies {
  activity: ActivityStore;
  toast: typeof addToast;
  userId: string | null;
  visibleTrack: () => string | null;
  resolveTrack: (trackId: string) => Promise<{ projectId: string; trackTitle: string } | null>;
  wasCancelledHere?: (runId: string) => boolean;
}

/** Announces terminal runs once. The activity store's id dedupe is shared across tabs. */
export async function announceTerminalRun(
  run: TerminalRun,
  deps: RunAnnouncerDependencies,
): Promise<void> {
  if (run.status !== 'succeeded' && run.status !== 'failed' && run.status !== 'cancelled') return;
  if (!deps.userId) return;
  let resolved: { projectId: string; trackTitle: string } | null = null;
  try {
    resolved = await deps.resolveTrack(run.track_id);
  } catch {
    // The activity entry remains useful, but cannot safely link without project metadata.
  }
  const localCancel = run.status === 'cancelled' && (deps.wasCancelledHere?.(run.id) ?? false);
  const isVisible = deps.visibleTrack() === run.track_id;
  const entry = {
    id: `studio_run:${run.id}`,
    kind: 'studio_run' as const,
    at: new Date().toISOString(),
    read: localCancel || isVisible,
    runId: run.id,
    runKind: run.kind,
    status: run.status,
    trackId: run.track_id,
    projectId: resolved?.projectId ?? '',
    trackTitle: resolved?.trackTitle ?? m.studio_run_unknown_track(),
  };
  const added = deps.activity.add(deps.userId, entry);
  if (!added || isVisible || localCancel) return;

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
  run: TerminalRun,
  queryClient: QueryClient,
  userId = getCurrentUser()?.id ?? null,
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
    wasCancelledHere: consumeCancelledHere,
  });
}
