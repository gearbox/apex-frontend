import { ROUTES } from '$lib/utils/routes';
export const studioNewProject = (artistId?: string) =>
  `${ROUTES.studio}/new${artistId ? `?artist=${encodeURIComponent(artistId)}` : ''}`;
export const studioIntegrations = () => `${ROUTES.studio}/integrations`;
export const studioProject = (id: string) => `${ROUTES.studio}/${encodeURIComponent(id)}`;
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
    routeId === '/(app)/(workspace)/app/studio/[projectId]/tracks/[trackId]/import' ||
    routeId === '/(app)/(workspace)/app/studio/[projectId]/tracks/[trackId]/history' ||
    routeId === '/(app)/(workspace)/app/studio/[projectId]/tracks/[trackId]/edit' ||
    routeId ===
      '/(app)/(workspace)/app/studio/[projectId]/tracks/[trackId]/audio/[audioId]/timeline'
  ) {
    return trackId ? studioTrack(projectId, trackId) : studioProject(projectId);
  }
  if (
    routeId === '/(app)/(workspace)/app/studio/[projectId]/settings' ||
    routeId === '/(app)/(workspace)/app/studio/[projectId]/tracks/[trackId]'
  ) {
    return studioProject(projectId);
  }
  return ROUTES.studio;
}
