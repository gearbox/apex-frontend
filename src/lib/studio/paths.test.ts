import { expect, it } from 'vitest';
import { jobDetail, ROUTES } from '$lib/utils/routes';
import {
  artistInterviewMemoryDraft,
  studioProject,
  studioTrack,
  studioTrackEdit,
  workspaceBack,
} from './paths';

it.each([
  ['/(app)/(workspace)/projects/[projectId]', ROUTES.projects],
  ['/(app)/(workspace)/projects/[projectId]/tracks/[trackId]', studioProject('p1')],
  ['/(app)/(workspace)/projects/[projectId]/settings', studioProject('p1')],
])('workspaceBack routes %s to %s', (routeId, expected) => {
  expect(workspaceBack(routeId, 'p1')).toBe(expected);
});

it.each([
  ['/(app)/(workspace)/projects/[projectId]/tracks/[trackId]/import'],
  ['/(app)/(workspace)/projects/[projectId]/tracks/[trackId]/history'],
  ['/(app)/(workspace)/projects/[projectId]/tracks/[trackId]/edit'],
  ['/(app)/(workspace)/projects/[projectId]/tracks/[trackId]/audio/[audioId]/timeline'],
])('workspaceBack returns from %s to its track', (routeId) => {
  expect(workspaceBack(routeId, 'p1', 't1')).toBe(studioTrack('p1', 't1'));
});

it('builds the song editor route', () => {
  expect(studioTrackEdit('p1', 't1')).toBe(`${studioTrack('p1', 't1')}/edit`);
});

it('builds an encoded memory draft deep link', () => {
  expect(artistInterviewMemoryDraft('artist 1', 'chat/1', 'draft?1')).toBe(
    `${ROUTES.artists}/artist%201/interview/chat%2F1?memory_draft=draft%3F1`,
  );
});

it('builds an encoded job detail route', () => {
  expect(jobDetail('job/1')).toBe('/jobs/job%2F1');
});
