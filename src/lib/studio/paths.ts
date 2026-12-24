import type { RouteId } from '$app/types';
import { ROUTES } from '$lib/utils/routes';
export const studioNewProject = (artistId?: string) =>
  `${ROUTES.projects}/new${artistId ? `?artist=${encodeURIComponent(artistId)}` : ''}`;
export const studioProject = (id: string) => `${ROUTES.projects}/${encodeURIComponent(id)}`;
export const studioProjectSettings = (id: string) => `${studioProject(id)}/settings`;
export const studioTrack = (projectId: string, trackId: string) =>
  `${studioProject(projectId)}/tracks/${encodeURIComponent(trackId)}`;
export const studioTrackImport = (projectId: string, trackId: string) =>
  `${studioTrack(projectId, trackId)}/import`;
export const studioTrackEdit = (projectId: string, trackId: string) =>
  `${studioTrack(projectId, trackId)}/edit`;
export const studioTrackHistory = (projectId: string, trackId: string) =>
  `${studioTrack(projectId, trackId)}/history`;
export const studioTrackTimeline = (
  projectId: string,
  trackId: string,
  audioId: string,
  timelineId?: string,
) =>
  `${studioTrack(projectId, trackId)}/audio/${encodeURIComponent(audioId)}/timeline${timelineId ? `?version=${encodeURIComponent(timelineId)}` : ''}`;
export const artistProfile = (id: string) => `${ROUTES.artists}/${encodeURIComponent(id)}/profile`;
export const castMember = (id: string) => `${ROUTES.cast}/${encodeURIComponent(id)}`;
export const castNew = (performerFor?: string) =>
  `${ROUTES.cast}/new${performerFor ? `?performer_for=${encodeURIComponent(performerFor)}` : ''}`;
export const artistInterview = (id: string) =>
  `${ROUTES.artists}/${encodeURIComponent(id)}/interview`;
export const artistInterviewNew = (id: string) => `${artistInterview(id)}/new`;
export const artistInterviewChat = (id: string, chatId: string) =>
  `${artistInterview(id)}/${encodeURIComponent(chatId)}`;
export const artistInterviewMemoryDraft = (artistId: string, chatId: string, draftId: string) =>
  `${artistInterviewChat(artistId, chatId)}?memory_draft=${encodeURIComponent(draftId)}`;

export function workspaceBack(
  routeId: string | null | undefined,
  projectId: string,
  trackId?: string | null,
): string {
  if (
    routeId ===
      ('/(app)/(workspace)/projects/[projectId]/tracks/[trackId]/import' satisfies RouteId) ||
    routeId ===
      ('/(app)/(workspace)/projects/[projectId]/tracks/[trackId]/history' satisfies RouteId) ||
    routeId ===
      ('/(app)/(workspace)/projects/[projectId]/tracks/[trackId]/edit' satisfies RouteId) ||
    routeId ===
      ('/(app)/(workspace)/projects/[projectId]/tracks/[trackId]/audio/[audioId]/timeline' satisfies RouteId)
  ) {
    return trackId ? studioTrack(projectId, trackId) : studioProject(projectId);
  }
  if (
    routeId === ('/(app)/(workspace)/projects/[projectId]/settings' satisfies RouteId) ||
    routeId === ('/(app)/(workspace)/projects/[projectId]/tracks/[trackId]' satisfies RouteId)
  ) {
    return studioProject(projectId);
  }
  return ROUTES.projects;
}
