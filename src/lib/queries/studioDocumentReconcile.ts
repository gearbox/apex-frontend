import type { QueryClient } from '@tanstack/svelte-query';
import { studioKeys } from './studio';
import { studioMutationKeys } from './studioTracks';

/** Refresh track documents after the last document mutation finishes. */
export function reconcileTrackDocuments(qc: QueryClient, projectId: string, trackId: string): void {
  if (qc.isMutating({ mutationKey: studioMutationKeys.trackDocuments(trackId) }) > 1) return;
  void qc.invalidateQueries({ queryKey: studioKeys.track(trackId), exact: true });
  void qc.invalidateQueries({ queryKey: studioKeys.versions(trackId, 'plan') });
  void qc.invalidateQueries({ queryKey: studioKeys.versions(trackId, 'lyrics') });
  void qc.invalidateQueries({ queryKey: studioKeys.tracks(projectId) });
  void qc.invalidateQueries({ queryKey: [...studioKeys.track(trackId), 'suno-export'] });
}
