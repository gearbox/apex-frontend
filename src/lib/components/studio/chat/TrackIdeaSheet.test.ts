import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { delay, http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import { get } from 'svelte/store';
import { setAuth, clearAuth } from '$lib/stores/auth';
import { makeCursorPage, makeProjectProfile, makeTrack } from '../../../../mocks/factories/studio';
import { makeUserProfile } from '../../../../mocks/factories/user';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { server } from '../../../../mocks/server';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { clearToasts, toasts } from '$lib/stores/toasts';
import { clearAllRunFormsForTesting, getRunForms } from '$lib/studio/runForms.svelte';
import { STUDIO_LIMITS } from '$lib/studio/limits';
import { studioKeys } from '$lib/queries/studio';
import TrackIdeaSheet from './TrackIdeaSheet.svelte';

const navigation = vi.hoisted(() => ({ goto: vi.fn() }));
vi.mock('$app/navigation', () => ({ goto: navigation.goto }));

const artistId = 'track-idea-artist';
const excerpt = { text: 'A vivid idea\nwith another line', fromSelection: false };

function setup(retry: boolean | number = false) {
  const user = makeUserProfile({ id: 'track-idea-user' });
  setAuth(
    { accessToken: 'a', refreshToken: 'r', expiresAt: 'later', contentCookieExpiresAt: 'later' },
    user,
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry, retryDelay: 10 }, mutations: { retry: false } },
  });
  const view = render(QueryHarness, {
    props: {
      component: TrackIdeaSheet as Component<object>,
      componentProps: {
        artistId,
        artistName: 'Mira Vale',
        excerpt,
        onclose: vi.fn(),
      },
      client,
    },
  });
  return { client, user, view };
}

function project(
  id: string,
  name: string,
  overrides: Parameters<typeof makeProjectProfile>[0] = {},
) {
  return makeProjectProfile({
    library_project_id: id,
    name,
    artist_id: artistId,
    ...overrides,
  });
}

function mockProjects(projects: ReturnType<typeof makeProjectProfile>[]) {
  server.use(
    http.get(`${BASE}/v1/studio/projects`, () =>
      HttpResponse.json(makeCursorPage(projects, 30, false)),
    ),
  );
}

function mockTracks(projectId: string, tracks: ReturnType<typeof makeTrack>[]) {
  server.use(
    http.get(`${BASE}/v1/studio/projects/${projectId}/tracks`, () => HttpResponse.json(tracks)),
  );
}

afterEach(() => {
  cleanup();
  clearAuth();
  clearToasts();
  clearAllRunFormsForTesting();
  navigation.goto.mockReset();
});

describe('TrackIdeaSheet', () => {
  it('stops auto-paging after a next-page error', async () => {
    let secondPage = 0;
    server.use(
      http.get(`${BASE}/v1/studio/projects`, ({ request }) => {
        if (!new URL(request.url).searchParams.get('cursor')) {
          return HttpResponse.json(
            makeCursorPage(
              [project('project-other', 'Other Artist Project', { artist_id: 'other' })],
              30,
              true,
              'c2',
            ),
          );
        }
        secondPage += 1;
        return HttpResponse.json(
          { error: 'server_error', message: 'boom', status_code: 500 },
          { status: 500 },
        );
      }),
    );
    const { client } = setup(1);

    await screen.findByText("Couldn't load projects.");
    await delay(2500);
    expect(secondPage).toBeLessThanOrEqual(2);
    client.clear();
  });

  it('retries the failed next page, not the whole list', async () => {
    const target = project('project-after-retry', 'Project After Retry');
    let firstPage = 0;
    let secondPage = 0;
    let thirdPage = 0;
    server.use(
      http.get(`${BASE}/v1/studio/projects`, ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        if (!cursor) {
          firstPage += 1;
          return HttpResponse.json(
            makeCursorPage(
              [project('project-other', 'Other Artist Project', { artist_id: 'other' })],
              30,
              true,
              'c2',
            ),
          );
        }
        if (cursor === 'c2') {
          secondPage += 1;
          if (secondPage <= 2) {
            return HttpResponse.json(
              { error: 'server_error', message: 'boom', status_code: 500 },
              { status: 500 },
            );
          }
          return HttpResponse.json(makeCursorPage([target], 30, true, 'c3'));
        }
        thirdPage += 1;
        return HttpResponse.json(makeCursorPage([], 30, false));
      }),
    );
    const { client } = setup(1);

    await screen.findByText("Couldn't load projects.");
    expect(secondPage).toBe(2);
    await fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('Project After Retry')).toBeTruthy();
    await waitFor(() => expect(thirdPage).toBe(1));
    expect(firstPage).toBe(1);
    expect(secondPage).toBe(3);
    client.clear();
  });

  it('shows a spinner while auto-paging has found no project yet', async () => {
    let markNextPageStarted!: () => void;
    const nextPageStarted = new Promise<void>((resolve) => (markNextPageStarted = resolve));
    let finishNextPage!: () => void;
    const nextPage = new Promise<void>((resolve) => (finishNextPage = resolve));
    server.use(
      http.get(`${BASE}/v1/studio/projects`, async ({ request }) => {
        if (!new URL(request.url).searchParams.get('cursor')) {
          return HttpResponse.json(
            makeCursorPage(
              [project('project-other-spinner', 'Other Artist Project', { artist_id: 'other' })],
              30,
              true,
              'c2',
            ),
          );
        }
        markNextPageStarted();
        await nextPage;
        return HttpResponse.json(makeCursorPage([], 30, false));
      }),
    );
    const { client } = setup();

    await nextPageStarted;
    expect((await screen.findAllByRole('status')).length).toBeGreaterThan(0);
    finishNextPage();
    expect(await screen.findByText('Mira Vale has no project yet.')).toBeTruthy();
    client.clear();
  });

  it("lists the artist's projects only", async () => {
    mockProjects([
      project('project-mira', 'Mira Project'),
      project('project-other', 'Other Artist Project', { artist_id: 'another-artist' }),
    ]);
    const { client } = setup();

    expect(await screen.findByText('Mira Project')).toBeTruthy();
    expect(screen.queryByText('Other Artist Project')).toBeNull();
    client.clear();
  });

  it('uses the track limit from STUDIO_LIMITS for new tracks', async () => {
    const full = project('project-full', 'Full Project', {
      track_count: STUDIO_LIMITS.tracksPerProject,
    });
    mockProjects([full]);
    mockTracks(full.library_project_id, []);
    const { client } = setup();

    await fireEvent.click(await screen.findByText('Full Project'));
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(screen.queryByRole('button', { name: 'New track in Full Project' })).toBeNull();
    client.clear();
  });

  it('creates a titled track', async () => {
    const target = project('project-create', 'Create Project');
    const created = makeTrack({
      id: 'track-created-from-idea',
      library_project_id: target.library_project_id,
      title: 'A vivid idea',
    });
    mockProjects([target]);
    mockTracks(target.library_project_id, []);
    let body: Record<string, unknown> | null = null;
    server.use(
      http.post(
        `${BASE}/v1/studio/projects/${target.library_project_id}/tracks`,
        async ({ request }) => {
          body = (await request.json()) as Record<string, unknown>;
          return HttpResponse.json(created, { status: 201 });
        },
      ),
    );
    const { client } = setup();
    await fireEvent.click(await screen.findByText('Create Project'));
    await fireEvent.click(
      await screen.findByRole('button', { name: 'New track in Create Project' }),
    );

    await waitFor(() => expect(body).toEqual({ title: 'A vivid idea' }));
    await waitFor(() =>
      expect(navigation.goto).toHaveBeenCalledWith(
        `/app/studio/${target.library_project_id}/tracks/${created.id}?compose=plan`,
      ),
    );
    expect(getRunForms('track-idea-user', created.id).plan.brief).toBe(excerpt.text);
    client.clear();
  });

  it('asks before replacing a brief', async () => {
    const target = project('project-replace', 'Replace Project');
    const track = makeTrack({
      id: 'track-existing-brief',
      library_project_id: target.library_project_id,
    });
    mockProjects([target]);
    mockTracks(target.library_project_id, [track]);
    const forms = getRunForms('track-idea-user', track.id);
    forms.plan.brief = 'Existing unsent brief';
    const { client } = setup();

    await fireEvent.click(await screen.findByText('Replace Project'));
    await fireEvent.click(await screen.findByRole('button', { name: track.title }));
    const dialog = await screen.findByRole('dialog', { name: 'Replace the brief?' });
    expect(dialog.textContent).toContain('This track already has an unsent brief.');
    await fireEvent.click(within(dialog).getByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(navigation.goto).toHaveBeenCalled());
    expect(forms.plan.brief).toBe(excerpt.text);
    client.clear();
  });

  it('late track create writes the brief and toasts a link to the track', async () => {
    const target = project('project-late', 'Late Project');
    const created = makeTrack({ id: 'track-late', library_project_id: target.library_project_id });
    mockProjects([target]);
    mockTracks(target.library_project_id, []);
    let markStarted!: () => void;
    const requestStarted = new Promise<void>((resolve) => (markStarted = resolve));
    let finishRequest!: () => void;
    const request = new Promise<void>((resolve) => (finishRequest = resolve));
    server.use(
      http.post(`${BASE}/v1/studio/projects/${target.library_project_id}/tracks`, async () => {
        markStarted();
        await request;
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    const { client, view } = setup();
    await fireEvent.click(await screen.findByText('Late Project'));
    await fireEvent.click(await screen.findByRole('button', { name: 'New track in Late Project' }));
    await requestStarted;
    view.unmount();
    finishRequest();

    await waitFor(() => expect(get(toasts)).toHaveLength(1));
    expect(navigation.goto).not.toHaveBeenCalled();
    expect(getRunForms('track-idea-user', created.id).plan.brief).toBe(excerpt.text);
    expect(get(toasts)[0]).toMatchObject({
      type: 'success',
      message: 'Track created. The excerpt is waiting in its Plan brief.',
      action: {
        label: 'Open',
        href: `/app/studio/${target.library_project_id}/tracks/${created.id}?compose=plan`,
      },
    });
    client.clear();
  });

  it('keeps project and track rows after refetch errors', async () => {
    const target = project('project-refetch', 'Refetch Project');
    const track = makeTrack({ id: 'track-refetch', library_project_id: target.library_project_id });
    let projectReads = 0;
    let trackReads = 0;
    server.use(
      http.get(`${BASE}/v1/studio/projects`, () => {
        projectReads += 1;
        return projectReads === 1
          ? HttpResponse.json(makeCursorPage([target], 30, false))
          : HttpResponse.json(
              { error: 'server_error', message: 'Projects offline', status_code: 500 },
              { status: 500 },
            );
      }),
      http.get(`${BASE}/v1/studio/projects/${target.library_project_id}/tracks`, () => {
        trackReads += 1;
        return trackReads === 1
          ? HttpResponse.json([track])
          : HttpResponse.json(
              { error: 'server_error', message: 'Tracks offline', status_code: 500 },
              { status: 500 },
            );
      }),
    );
    const { client } = setup();
    expect(await screen.findByText('Refetch Project')).toBeTruthy();
    await fireEvent.click(screen.getByText('Refetch Project'));
    expect(await screen.findByRole('button', { name: track.title })).toBeTruthy();

    await client.invalidateQueries({ queryKey: studioKeys.projects() });
    await screen.findByText("Couldn't load projects.");
    expect(screen.getByText('Refetch Project')).toBeTruthy();
    await client.invalidateQueries({ queryKey: studioKeys.tracks(target.library_project_id) });
    await waitFor(() => expect(screen.getAllByText("Couldn't load projects.")).toHaveLength(2));
    expect(screen.getByRole('button', { name: track.title })).toBeTruthy();
    client.clear();
  });
});
