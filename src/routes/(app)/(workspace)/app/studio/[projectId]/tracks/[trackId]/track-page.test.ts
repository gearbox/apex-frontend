import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { get } from 'svelte/store';
import { http, HttpResponse } from 'msw';
import QueryHarness from '../../../../../../../../tests/QueryHarness.svelte';
import { server } from '../../../../../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../../../../../mocks/config';
import {
  makeTrack,
  makeTrackDetail,
  makePlanVersion,
  makeLyricsVersion,
  makeRun,
  makeTrackAudio,
  makeSunoConnection,
  makeSunoGeneration,
  makeSunoSongVersion,
} from '../../../../../../../../mocks/factories/studio';
import { makeAudioMediaObject } from '../../../../../../../../mocks/factories/media';
import { makeUserProfile } from '../../../../../../../../mocks/factories/user';
import { studioRunsAvailable } from '$lib/queries/studioRuns';
import { resetStudioRunsCapability } from '$lib/queries/studioRunsAvailability';
import { clearAuth, setAuth } from '$lib/stores/auth';
import { clearAllRunFormsForTesting, getRunForms } from '$lib/studio/runForms.svelte';
import type { Component } from 'svelte';
import { studioKeys } from '$lib/queries/studio';
import { clearToasts, toasts } from '$lib/stores/toasts';
import { installMediaElementStubs } from '$lib/media/testing/mediaElementStubs';
import { setSunoMockState } from '../../../../../../../../mocks/handlers/integrations';
const state = vi.hoisted(() => ({
  goto: vi.fn().mockResolvedValue(undefined),
  setPage: undefined as ((value: unknown) => void) | undefined,
}));
vi.mock('$app/navigation', () => ({
  goto: state.goto,
  afterNavigate: vi.fn(),
  replaceState: vi.fn(),
}));
vi.mock('$app/stores', async () => {
  const { writable } = await import('svelte/store');
  const initial = pageValue('t');
  const page = writable(initial);
  state.setPage = (value) => page.set(value as typeof initial);
  return { page };
});
import { goto } from '$app/navigation';
import TrackPage from './+page.svelte';
import TrackPageLayoutHarness from './TrackPageLayoutHarness.svelte';
import { makeProjectProfile } from '../../../../../../../../mocks/factories/studio';
function pageValue(trackId: string, composePlan = false) {
  const url = new URL(`http://localhost/app/studio/p/tracks/${trackId}`);
  if (composePlan) url.searchParams.set('compose', 'plan');
  return {
    params: { projectId: 'p', trackId },
    url,
    route: { id: '/(app)/(workspace)/app/studio/[projectId]/tracks/[trackId]' },
  };
}
function show(
  runsResponse: () => Response = () =>
    HttpResponse.json({ items: [], limit: 10, has_more: false, next_cursor: null }),
) {
  server.use(http.get(`${BASE}/v1/studio/tracks/:trackId/runs`, runsResponse));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, retryDelay: 0 }, mutations: { retry: false } },
  });
  render(QueryHarness, {
    props: { component: TrackPage as Component<object>, componentProps: {}, client },
  });
  return client;
}
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  state.setPage?.(pageValue('t'));
  clearToasts();
});
describe('read-only track', () => {
  it('matches lyrics by section id, hides instrumental lines and renders text safely', async () => {
    const plan = makePlanVersion({
      content: {
        title: 'Song',
        instrumental: false,
        references: [],
        sections: [
          { id: 'one', kind: 'verse', label: 'First' },
          { id: 'two', kind: 'chorus', label: 'Second' },
          { id: 'three', kind: 'instrumental', label: 'Solo', instrumental: true },
        ],
      },
    });
    const lyrics = makeLyricsVersion({
      content: {
        language: 'en',
        sections: [
          { section_id: 'two', lines: [{ text: 'second line' }] },
          { section_id: 'three', lines: [{ text: 'hidden line' }] },
          { section_id: 'one', lines: [{ text: '<img src=x onerror=alert(1)>' }] },
        ],
      },
    });
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t`, () =>
        HttpResponse.json(
          makeTrackDetail({
            id: 't',
            library_project_id: 'p',
            current_plan: plan,
            current_lyrics: lyrics,
          }),
        ),
      ),
    );
    const client = show();
    await screen.findByRole('heading', { name: 'Plan' });
    const planSection = screen.getByRole('heading', { name: 'Plan' }).closest('section')!;
    const lyricsSection = screen.getByRole('heading', { name: 'Lyrics' }).closest('section')!;
    expect(within(planSection).getByText('First')).toBeTruthy();
    expect(within(lyricsSection).getByText('First')).toBeTruthy();
    expect(within(lyricsSection).getByText('<img src=x onerror=alert(1)>')).toBeTruthy();
    expect(within(planSection).queryByText('second line')).toBeNull();
    expect(within(lyricsSection).getByText('second line')).toBeTruthy();
    expect(within(lyricsSection).queryByText('hidden line')).toBeNull();
    expect(screen.queryByText('hidden line')).toBeNull();
    expect(document.querySelector('img')).toBeNull();
    client.clear();
  });
  it('links the empty plan state to Suno import', async () => {
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t`, () =>
        HttpResponse.json(makeTrackDetail({ id: 't', library_project_id: 'p' })),
      ),
    );
    const client = show();
    const emptyPlan = await screen.findByText(/No plan yet/);
    expect(
      within(emptyPlan.closest('p')!).getByRole('link', { name: 'Paste from Suno' }),
    ).toBeTruthy();
    expect(screen.queryByText('No lyrics yet')).toBeNull();
    client.clear();
  });
  it('keeps the loaded track visible when a refetch fails', async () => {
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t`, () =>
        HttpResponse.json(
          makeTrackDetail({ id: 't', library_project_id: 'p', title: 'Still here' }),
        ),
      ),
    );
    const client = show();
    expect(await screen.findByText('Still here')).toBeTruthy();
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t`, () =>
        HttpResponse.json(
          { error: 'server_error', message: 'failed', status_code: 500 },
          { status: 500 },
        ),
      ),
    );
    await client.refetchQueries({ queryKey: studioKeys.track('t') });
    expect(screen.getByText('Still here')).toBeTruthy();
    expect(await screen.findByRole('status')).toBeTruthy();
    client.clear();
  });
});

it('a missing track explains and links back to its project', async () => {
  server.use(
    http.get(`${BASE}/v1/studio/tracks/t`, () =>
      HttpResponse.json(
        { error: 'track_not_found', message: 'missing', status_code: 404 },
        { status: 404 },
      ),
    ),
  );
  const client = show();
  expect(
    await screen.findByRole('heading', { name: "This track isn't here any more." }),
  ).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Back to project' }).getAttribute('href')).toBe(
    '/app/studio/p',
  );
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  client.clear();
});

it('a track from another project redirects to its own URL', async () => {
  server.use(
    http.get(`${BASE}/v1/studio/tracks/t`, () =>
      HttpResponse.json(makeTrackDetail({ id: 't', library_project_id: 'other-project' })),
    ),
  );
  const client = show();
  await waitFor(() =>
    expect(goto).toHaveBeenCalledWith('/app/studio/other-project/tracks/t', {
      replaceState: true,
    }),
  );
  client.clear();
});

it('title rename can be cancelled and returns focus to Rename', async () => {
  server.use(
    http.get(`${BASE}/v1/studio/tracks/t`, () =>
      HttpResponse.json(makeTrackDetail({ id: 't', library_project_id: 'p', title: 'First' })),
    ),
  );
  const client = show();
  await screen.findByRole('heading', { name: 'First' });
  expect(document.querySelectorAll('h1')).toHaveLength(1);
  const trigger = screen.getByRole('button', { name: 'Rename' });
  await fireEvent.click(trigger);
  const input = (await screen.findByRole('textbox', { name: 'Rename' })) as HTMLInputElement;
  await waitFor(() => expect(document.activeElement).toBe(input));
  expect(input.selectionStart).toBe(0);
  expect(input.selectionEnd).toBe('First'.length);
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  await fireEvent.keyDown(input, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Rename' })).toBeNull());
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Rename' }));
  client.clear();
});

it('Save stays disabled while a rename is pending, even after typing', async () => {
  let releaseRename!: () => void;
  let renameStarted!: () => void;
  const renameGate = new Promise<void>((resolve) => (releaseRename = resolve));
  const renameRequested = new Promise<void>((resolve) => (renameStarted = resolve));
  let patches = 0;
  server.use(
    http.get(`${BASE}/v1/studio/tracks/t`, () =>
      HttpResponse.json(makeTrackDetail({ id: 't', library_project_id: 'p', title: 'First' })),
    ),
    http.patch(`${BASE}/v1/studio/tracks/t`, async ({ request }) => {
      patches++;
      const body = (await request.json()) as { title: string };
      renameStarted();
      await renameGate;
      return HttpResponse.json(makeTrack({ id: 't', library_project_id: 'p', title: body.title }));
    }),
  );
  const client = show();
  await screen.findByRole('heading', { name: 'First' });
  await fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
  const input = (await screen.findByRole('textbox', { name: 'Rename' })) as HTMLInputElement;
  await fireEvent.input(input, { target: { value: 'Second' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await renameRequested;
  await fireEvent.input(input, { target: { value: 'Later edit' } });
  const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  await fireEvent.click(save);
  expect(patches).toBe(1);
  releaseRename();
  await waitFor(() => expect(save.disabled).toBe(false));
  expect(input.value).toBe('Later edit');
  expect(patches).toBe(1);
  client.clear();
});

it('switching tracks discards the rename draft', async () => {
  const trackA = makeTrackDetail({ id: 'a', library_project_id: 'p', title: 'Track A' });
  const trackB = makeTrackDetail({ id: 'b', library_project_id: 'p', title: 'Track B' });
  let patches = 0;
  server.use(
    http.get(`${BASE}/v1/studio/tracks/:trackId/runs`, () =>
      HttpResponse.json({ items: [], limit: 10, has_more: false, next_cursor: null }),
    ),
    http.get(`${BASE}/v1/studio/projects/p`, () =>
      HttpResponse.json(makeProjectProfile({ library_project_id: 'p', name: 'Release' })),
    ),
    http.get(`${BASE}/v1/studio/projects/p/tracks`, () =>
      HttpResponse.json([
        makeTrack({ id: 'a', library_project_id: 'p', title: 'Track A' }),
        makeTrack({ id: 'b', library_project_id: 'p', title: 'Track B', position: 1 }),
      ]),
    ),
    http.get(`${BASE}/v1/studio/tracks/a`, () => HttpResponse.json(trackA)),
    http.get(`${BASE}/v1/studio/tracks/b`, () => HttpResponse.json(trackB)),
    http.patch(`${BASE}/v1/studio/tracks/:id`, () => {
      patches++;
      return HttpResponse.json({});
    }),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  state.setPage?.(pageValue('a'));
  render(QueryHarness, {
    props: {
      component: TrackPageLayoutHarness as Component<object>,
      componentProps: {},
      client,
    },
  });
  await screen.findByRole('heading', { name: 'Track A' });
  await fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
  await fireEvent.input(await screen.findByRole('textbox', { name: 'Rename' }), {
    target: { value: 'Track A draft' },
  });

  state.setPage?.(pageValue('b'));
  await screen.findByRole('heading', { name: 'Track B' });
  expect(screen.queryByRole('textbox', { name: 'Rename' })).toBeNull();
  expect(screen.getByRole('heading', { name: 'Track B' })).toBeTruthy();
  expect(patches).toBe(0);
  client.clear();
});

describe('planner runs on the track page', () => {
  const emptyRuns = { items: [], limit: 10, has_more: false, next_cursor: null };
  const runsPage = (items: unknown[]) => HttpResponse.json({ ...emptyRuns, items });

  beforeEach(() => {
    setAuth(
      {
        accessToken: 'access',
        refreshToken: 'refresh',
        expiresAt: new Date(Date.now() + 900_000).toISOString(),
        contentCookieExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
      makeUserProfile({ id: 'user-1' }),
    );
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t`, () =>
        HttpResponse.json(makeTrackDetail({ id: 't', library_project_id: 'p', title: 'Song' })),
      ),
      http.get(`${BASE}/v1/studio/projects/p`, () =>
        HttpResponse.json(makeProjectProfile({ library_project_id: 'p', name: 'Release' })),
      ),
    );
  });

  afterEach(() => {
    clearAllRunFormsForTesting();
    resetStudioRunsCapability();
    clearAuth();
  });

  const aiButton = () => screen.queryByRole('button', { name: 'AI' });

  it('a 404 on the runs list hides AI and the panel', async () => {
    const client = show();
    // `show` answers the list with a page; the later handler wins before the request is sent.
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t/runs`, () =>
        HttpResponse.json(
          { error: 'not_found', message: 'Unavailable', status_code: 404 },
          { status: 404 },
        ),
      ),
    );
    await screen.findByRole('heading', { name: 'Song' });
    await waitFor(() => expect(get(studioRunsAvailable)).toBe(false));

    expect(aiButton()).toBeNull();
    expect(screen.queryByRole('heading', { name: 'AI runs' })).toBeNull();
    client.clear();
  });

  it('a runs refetch error keeps the AI button', async () => {
    const client = show();
    client.setDefaultOptions({ queries: { retry: false, retryDelay: 0 } });
    await screen.findByRole('button', { name: 'AI' });
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t/runs`, () =>
        HttpResponse.json(
          { error: 'server_error', message: 'failed', status_code: 500 },
          { status: 500 },
        ),
      ),
    );

    await client.refetchQueries({ queryKey: studioKeys.runs('t') });

    expect(await screen.findByText(/Runs could not refresh/u)).toBeTruthy();
    expect(aiButton()).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'AI runs' })).toBeTruthy();
    client.clear();
  });

  it('an initial runs 500 shows the panel error with Retry and no AI button', async () => {
    const client = show();
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t/runs`, () =>
        HttpResponse.json(
          { error: 'server_error', message: 'failed', status_code: 500 },
          { status: 500 },
        ),
      ),
    );

    const panelHeading = await screen.findByRole('heading', { name: 'AI runs' });
    const panel = panelHeading.closest('section')!;
    expect(await within(panel).findByRole('alert')).toBeTruthy();
    expect(within(panel).getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(aiButton()).toBeNull();
    client.clear();
  });

  it('Retry after an initial failure brings the AI button back', async () => {
    let failed = true;
    const client = show();
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t/runs`, () =>
        failed
          ? HttpResponse.json(
              { error: 'server_error', message: 'failed', status_code: 500 },
              { status: 500 },
            )
          : runsPage([]),
      ),
    );

    const panelHeading = await screen.findByRole('heading', { name: 'AI runs' });
    const panel = panelHeading.closest('section')!;
    await within(panel).findByRole('alert');
    failed = false;
    await fireEvent.click(within(panel).getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('button', { name: 'AI' })).toBeTruthy();
    expect(within(panel).queryByRole('alert')).toBeNull();
    client.clear();
  });

  it('Try again is disabled while another run is active and the draft is untouched', async () => {
    const forms = getRunForms('user-1', 't');
    forms.plan.brief = 'my unsent draft';
    server.use(
      http.get(`${BASE}/v1/studio/runs/run-active`, () =>
        HttpResponse.json(makeRun({ id: 'run-active', track_id: 't', status: 'running' })),
      ),
    );
    const client = show();
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t/runs`, () =>
        runsPage([
          makeRun({ id: 'run-active', track_id: 't', status: 'running' }),
          makeRun({ id: 'run-failed', track_id: 't', status: 'failed' }),
        ]),
      ),
    );
    await client.refetchQueries({ queryKey: studioKeys.runs('t') });

    const failedCard = await waitFor(() => {
      const card = document.querySelector<HTMLElement>('[data-run-id="run-failed"]');
      expect(card).toBeTruthy();
      return card!;
    });
    const retry = within(failedCard).getByRole('button', {
      name: 'Try again',
    }) as HTMLButtonElement;
    expect(retry.disabled).toBe(true);
    await fireEvent.click(retry);

    expect(forms.plan.brief).toBe('my unsent draft');
    expect(screen.queryByRole('dialog', { name: 'Plan with AI' })).toBeNull();
    client.clear();
  });

  it('the AI button and Try again are disabled while a submission is pending', async () => {
    let release!: () => void;
    let started!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const requested = new Promise<void>((resolve) => (started = resolve));
    const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });
    const forms = getRunForms('user-1', 't');
    forms.plan.brief = 'A plan brief';
    server.use(
      http.post(`${BASE}/v1/studio/tracks/t/runs`, async () => {
        started();
        await gate;
        return HttpResponse.json(makeRun({ id: 'run-new', track_id: 't', status: 'queued' }), {
          status: 202,
        });
      }),
      http.get(`${BASE}/v1/studio/runs/run-new`, () =>
        HttpResponse.json(makeRun({ id: 'run-new', track_id: 't', status: 'queued' })),
      ),
    );
    const client = show();
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t/runs`, () =>
        runsPage([makeRun({ id: 'run-failed', track_id: 't', status: 'failed' })]),
      ),
    );
    await client.refetchQueries({ queryKey: studioKeys.runs('t') });
    await fireEvent.click(await screen.findByRole('button', { name: 'AI' }));
    const dialog = await screen.findByRole('dialog', { name: 'Plan with AI' });
    await fireEvent.click(dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!);
    await requested;

    expect((screen.getByRole('button', { name: 'AI' }) as HTMLButtonElement).disabled).toBe(true);
    const card = document.querySelector<HTMLElement>('[data-run-id="run-failed"]')!;
    expect(
      (within(card).getByRole('button', { name: 'Try again' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(forms.pending).not.toBeNull();

    release();
    await waitFor(() => expect(forms.pending).toBeNull());
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
    if (originalScrollIntoView) {
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
        configurable: true,
        value: originalScrollIntoView,
      });
    } else {
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    }
    client.clear();
  });

  it('Write lyrics with AI is disabled while a run is active', async () => {
    const completed = makeRun({
      id: 'run-completed',
      track_id: 't',
      kind: 'plan',
      status: 'succeeded',
      result_plan_version_id: 'plan-result',
    });
    const active = makeRun({ id: 'run-active', track_id: 't', status: 'running' });
    const deepLink = pageValue('t');
    deepLink.url.searchParams.set('run', completed.id);
    state.setPage?.(deepLink);
    server.use(
      http.get(`${BASE}/v1/studio/runs/run-completed`, () => HttpResponse.json(completed)),
      http.get(`${BASE}/v1/studio/versions/plan-result`, () =>
        HttpResponse.json(makePlanVersion({ id: 'plan-result', track_id: 't' })),
      ),
      http.get(`${BASE}/v1/studio/runs/run-active`, () => HttpResponse.json(active)),
      http.put(`${BASE}/v1/studio/tracks/t/current`, () =>
        HttpResponse.json(makeTrack({ id: 't', library_project_id: 'p' })),
      ),
    );
    const client = show();
    server.use(http.get(`${BASE}/v1/studio/tracks/t/runs`, () => runsPage([active])));
    await client.refetchQueries({ queryKey: studioKeys.runs('t') });

    await fireEvent.click(await screen.findByRole('button', { name: 'Use this plan' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Write lyrics with AI' })).toBeTruthy(),
    );
    const writeLyrics = screen.getByRole('button', {
      name: 'Write lyrics with AI',
    }) as HTMLButtonElement;
    expect(writeLyrics.disabled).toBe(true);
    await fireEvent.click(writeLyrics);
    expect(screen.queryByRole('dialog', { name: 'Plan with AI' })).toBeNull();
    client.clear();
  });

  it('Activity / ?run= deep link to a run with a deleted result shows the removed state', async () => {
    const deleted = makeRun({
      id: 'run-deleted',
      track_id: 't',
      status: 'succeeded',
      result_plan_version_id: null,
    });
    const deepLink = pageValue('t');
    deepLink.url.searchParams.set('run', deleted.id);
    state.setPage?.(deepLink);
    server.use(http.get(`${BASE}/v1/studio/runs/run-deleted`, () => HttpResponse.json(deleted)));
    const client = show();

    expect(await screen.findByRole('heading', { name: 'This result was deleted' })).toBeTruthy();
    expect(screen.queryByText(/^Version v/u)).toBeNull();
    client.clear();
  });

  it('changing ?run= while the result sheet is open resets its confirmation and errors', async () => {
    const currentPlan = makePlanVersion({ id: 'current-plan', track_id: 't' });
    const currentLyrics = makeLyricsVersion({
      id: 'current-lyrics',
      track_id: 't',
      based_on_plan_version_id: currentPlan.id,
    });
    let latestTrack = makeTrackDetail({
      id: 't',
      library_project_id: 'p',
      current_plan_version_id: currentPlan.id,
      current_plan: currentPlan,
    });
    const runA = makeRun({
      id: 'run-A',
      track_id: 't',
      status: 'succeeded',
      result_plan_version_id: 'result-A',
    });
    const runB = makeRun({
      id: 'run-B',
      track_id: 't',
      status: 'succeeded',
      result_plan_version_id: 'result-B',
    });
    const deepLink = pageValue('t');
    deepLink.url.searchParams.set('run', runA.id);
    state.setPage?.(deepLink);
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t`, () => HttpResponse.json(latestTrack)),
      http.get(`${BASE}/v1/studio/runs/run-A`, () => HttpResponse.json(runA)),
      http.get(`${BASE}/v1/studio/runs/run-B`, () => HttpResponse.json(runB)),
      http.get(`${BASE}/v1/studio/versions/result-A`, () =>
        HttpResponse.json(
          makePlanVersion({
            id: 'result-A',
            track_id: 't',
            content: {
              title: 'Song',
              instrumental: false,
              references: [],
              sections: [{ id: 'a', kind: 'verse', label: 'Result A verse' }],
            },
          }),
        ),
      ),
      http.get(`${BASE}/v1/studio/versions/result-B`, () =>
        HttpResponse.json(
          makePlanVersion({
            id: 'result-B',
            track_id: 't',
            content: {
              title: 'Song',
              instrumental: false,
              references: [],
              sections: [{ id: 'b', kind: 'chorus', label: 'Result B chorus' }],
            },
          }),
        ),
      ),
      http.put(`${BASE}/v1/studio/tracks/t/current`, () => {
        latestTrack = makeTrackDetail({
          id: 't',
          library_project_id: 'p',
          current_plan_version_id: currentPlan.id,
          current_lyrics_version_id: currentLyrics.id,
          current_plan: currentPlan,
          current_lyrics: currentLyrics,
        });
        return HttpResponse.json(
          { error: 'server_error', message: 'failed', status_code: 500 },
          { status: 500 },
        );
      }),
    );
    const client = show();
    await screen.findByText('Result A verse');
    await fireEvent.click(screen.getByRole('button', { name: 'Use this plan' }));
    expect(await screen.findByText('Could not make this result current.')).toBeTruthy();
    await waitFor(() =>
      expect(
        client.getQueryData<ReturnType<typeof makeTrackDetail>>(studioKeys.track('t')),
      ).toMatchObject({ current_lyrics_version_id: currentLyrics.id }),
    );
    await fireEvent.click(screen.getByRole('button', { name: 'Use this plan' }));
    expect(screen.getByRole('dialog', { name: 'Use this result?' })).toBeTruthy();

    const next = pageValue('t');
    next.url.searchParams.set('run', runB.id);
    state.setPage?.(next);

    expect(await screen.findByText('Result B chorus')).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Use this result?' })).toBeNull();
    expect(screen.queryByText('Could not make this result current.')).toBeNull();
    client.clear();
  });

  it('after a version-not-found submit the AI action and panel stay', async () => {
    const plan = makePlanVersion({ id: 'plan-deleted', track_id: 't' });
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t`, () =>
        HttpResponse.json(
          makeTrackDetail({
            id: 't',
            library_project_id: 'p',
            current_plan: plan,
            current_plan_version_id: plan.id,
          }),
        ),
      ),
      http.post(`${BASE}/v1/studio/tracks/t/runs`, () =>
        HttpResponse.json(
          { error: 'plan_version_not_found', message: 'missing', status_code: 404 },
          { status: 404 },
        ),
      ),
    );
    const client = show();
    const ai = await screen.findByRole('button', { name: 'AI' });
    await fireEvent.click(ai);
    const dialog = await screen.findByRole('dialog', { name: 'Plan with AI' });
    await fireEvent.click(within(dialog).getByRole('button', { name: 'Lyrics' }));
    await fireEvent.input(dialog.querySelector<HTMLTextAreaElement>('#run-lyrics-brief')!, {
      target: { value: 'A hopeful song' },
    });
    await fireEvent.input(within(dialog).getByLabelText('Language tag'), {
      target: { value: 'en' },
    });
    await fireEvent.click(dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!);

    expect(
      await screen.findByText('This version no longer exists. The track was refreshed.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'AI' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'AI runs' })).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Plan with AI' })).toBeTruthy();
    client.clear();
  });

  it('Try again on an older revise run restores its lyrics version and targets', async () => {
    const currentPlan = makePlanVersion({
      id: 'plan-current',
      track_id: 't',
      content: {
        title: 'Song',
        instrumental: false,
        references: [],
        sections: [{ id: 'verse', kind: 'verse', label: 'Verse' }],
      },
    });
    const currentLyrics = makeLyricsVersion({
      id: 'lyrics-current',
      track_id: 't',
      based_on_plan_version_id: currentPlan.id,
      content: { language: 'en', sections: [{ section_id: 'verse', lines: [{ text: 'A line' }] }] },
    });
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t`, () =>
        HttpResponse.json(
          makeTrackDetail({
            id: 't',
            library_project_id: 'p',
            current_plan: currentPlan,
            current_lyrics: currentLyrics,
          }),
        ),
      ),
    );
    const oldTargets = { sections: ['old-verse'], lines: [{ section_id: 'old-chorus', line: 2 }] };
    const forms = getRunForms('user-1', 't');
    forms.revise_lyrics.instruction = 'Unsaved draft';
    forms.rememberAccepted('run-old', {
      kind: 'revise_lyrics',
      lyrics_version_id: 'lyrics-old',
      targets: oldTargets,
      instruction: 'Make this older verse brighter',
      avoid_words: [],
      memory_ids: [],
      auto_fill: true,
    });
    forms.rememberAccepted('run-new', {
      kind: 'revise_lyrics',
      lyrics_version_id: 'lyrics-new',
      targets: { sections: ['new-verse'], lines: [] },
      instruction: 'Newer run instruction',
      avoid_words: [],
      memory_ids: [],
      auto_fill: false,
    });
    const received: Array<Record<string, unknown>> = [];
    server.use(
      http.get(`${BASE}/v1/studio/runs/accepted-new`, () =>
        HttpResponse.json(
          makeRun({
            id: 'accepted-new',
            track_id: 't',
            kind: 'revise_lyrics',
            status: 'queued',
          }),
        ),
      ),
      http.post(`${BASE}/v1/studio/tracks/t/runs`, async ({ request }) => {
        received.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(
          makeRun({ id: 'accepted-new', track_id: 't', kind: 'revise_lyrics', status: 'queued' }),
          { status: 202 },
        );
      }),
    );
    const client = show();
    // Install the run item after show registers its default empty-list handler.
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t/runs`, () =>
        runsPage([
          makeRun({ id: 'run-old', track_id: 't', kind: 'revise_lyrics', status: 'failed' }),
        ]),
      ),
    );

    const runCard = await waitFor(() => {
      const element = document.querySelector<HTMLElement>('[data-run-id="run-old"]');
      expect(element).toBeTruthy();
      return element!;
    });
    await fireEvent.click(within(runCard).getByRole('button', { name: 'Try again' }));
    const dialog = await screen.findByRole('dialog', { name: 'Plan with AI' });
    expect(
      (within(dialog).getByLabelText('Revision instruction') as HTMLTextAreaElement).value,
    ).toBe('Make this older verse brighter');
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
    });
    await fireEvent.click(dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!);

    await waitFor(() => expect(received).toHaveLength(1));
    expect(received[0]).toMatchObject({
      kind: 'revise_lyrics',
      lyrics_version_id: 'lyrics-old',
      targets: oldTargets,
      instruction: 'Make this older verse brighter',
    });
    expect(forms.revise_lyrics.instruction).toBe('');
    client.clear();
  });

  it('Try again on a lyrics run labels the plan it was submitted with, not the current plan', async () => {
    const currentPlan = makePlanVersion({
      id: 'plan-v2',
      track_id: 't',
      version_number: 2,
    });
    const submittedPlan = makePlanVersion({
      id: 'plan-v1',
      track_id: 't',
      version_number: 1,
      is_current: false,
    });
    const forms = getRunForms('user-1', 't');
    forms.rememberAccepted('run-lyrics-v1', {
      kind: 'lyrics',
      plan_version_id: submittedPlan.id,
      brief: 'Keep this version',
      language: 'en',
      avoid_words: [],
      memory_ids: [],
      auto_fill: true,
    });
    let received: Record<string, unknown> | undefined;
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t`, () =>
        HttpResponse.json(
          makeTrackDetail({
            id: 't',
            library_project_id: 'p',
            current_plan_version_id: currentPlan.id,
            current_plan: currentPlan,
          }),
        ),
      ),
      http.get(`${BASE}/v1/studio/versions/plan-v1`, () => HttpResponse.json(submittedPlan)),
      http.get(`${BASE}/v1/studio/runs/run-accepted`, () =>
        HttpResponse.json(
          makeRun({ id: 'run-accepted', track_id: 't', kind: 'lyrics', status: 'queued' }),
        ),
      ),
      http.post(`${BASE}/v1/studio/tracks/t/runs`, async ({ request }) => {
        received = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          makeRun({ id: 'run-accepted', track_id: 't', kind: 'lyrics', status: 'queued' }),
          { status: 202 },
        );
      }),
    );
    const client = show();
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t/runs`, () =>
        runsPage([
          makeRun({ id: 'run-lyrics-v1', track_id: 't', kind: 'lyrics', status: 'failed' }),
        ]),
      ),
    );

    const card = await waitFor(() => {
      const element = document.querySelector<HTMLElement>('[data-run-id="run-lyrics-v1"]');
      expect(element).toBeTruthy();
      return element!;
    });
    await fireEvent.click(within(card).getByRole('button', { name: 'Try again' }));
    const dialog = await screen.findByRole('dialog', { name: 'Plan with AI' });
    expect(await within(dialog).findByText('For plan v1')).toBeTruthy();
    await fireEvent.click(dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!);

    await waitFor(() => expect(received).toMatchObject({ plan_version_id: 'plan-v1' }));
    expect(received).toMatchObject({ kind: 'lyrics', plan_version_id: 'plan-v1' });
    client.clear();
  });

  it('Try again on a revise run on older lyrics labels those lyrics in the targets line and the stale warning', async () => {
    const currentPlan = makePlanVersion({ id: 'plan-current', track_id: 't', version_number: 2 });
    const currentLyrics = makeLyricsVersion({
      id: 'lyrics-v3',
      track_id: 't',
      version_number: 3,
      based_on_plan_version_id: currentPlan.id,
    });
    const submittedLyrics = makeLyricsVersion({
      id: 'lyrics-v1',
      track_id: 't',
      version_number: 1,
      is_current: false,
    });
    const forms = getRunForms('user-1', 't');
    forms.rememberAccepted('run-revise-v1', {
      kind: 'revise_lyrics',
      lyrics_version_id: submittedLyrics.id,
      targets: { sections: ['verse'], lines: [] },
      instruction: 'Revise this older version',
      avoid_words: [],
      memory_ids: [],
      auto_fill: true,
    });
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t`, () =>
        HttpResponse.json(
          makeTrackDetail({
            id: 't',
            library_project_id: 'p',
            current_plan: currentPlan,
            current_lyrics: currentLyrics,
          }),
        ),
      ),
      http.get(`${BASE}/v1/studio/versions/lyrics-v1`, () => HttpResponse.json(submittedLyrics)),
    );
    const client = show();
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t/runs`, () =>
        runsPage([
          makeRun({ id: 'run-revise-v1', track_id: 't', kind: 'revise_lyrics', status: 'failed' }),
        ]),
      ),
    );

    const card = await waitFor(() => {
      const element = document.querySelector<HTMLElement>('[data-run-id="run-revise-v1"]');
      expect(element).toBeTruthy();
      return element!;
    });
    await fireEvent.click(within(card).getByRole('button', { name: 'Try again' }));
    const dialog = await screen.findByRole('dialog', { name: 'Plan with AI' });

    expect(await within(dialog).findByText('Targets from lyrics v1')).toBeTruthy();
    expect(
      await within(dialog).findByText(
        "The track's current lyrics changed. Your targets still apply to the version you selected (v1).",
      ),
    ).toBeTruthy();
    client.clear();
  });

  it('the selected lyrics version keeps its label when the current lyrics change during target selection', async () => {
    const plan = makePlanVersion({
      id: 'plan-current',
      track_id: 't',
      content: {
        title: 'Song',
        instrumental: false,
        references: [],
        sections: [{ id: 'verse', kind: 'verse', label: 'Verse' }],
      },
    });
    const lyricsV1 = makeLyricsVersion({
      id: 'lyrics-v1',
      track_id: 't',
      version_number: 1,
      based_on_plan_version_id: plan.id,
      content: {
        language: 'en',
        sections: [{ section_id: 'verse', lines: [{ text: 'Old line' }] }],
      },
    });
    const lyricsV2 = makeLyricsVersion({
      id: 'lyrics-v2',
      track_id: 't',
      version_number: 2,
      based_on_plan_version_id: plan.id,
      content: {
        language: 'en',
        sections: [{ section_id: 'verse', lines: [{ text: 'New line' }] }],
      },
    });
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t`, () =>
        HttpResponse.json(
          makeTrackDetail({
            id: 't',
            library_project_id: 'p',
            current_plan: plan,
            current_lyrics: lyricsV1,
          }),
        ),
      ),
      http.get(`${BASE}/v1/studio/versions/lyrics-v1`, () => HttpResponse.json(lyricsV1)),
    );
    const client = show();

    await fireEvent.click(await screen.findByRole('button', { name: 'AI' }));
    const form = await screen.findByRole('dialog', { name: 'Plan with AI' });
    await fireEvent.click(within(form).getByRole('button', { name: 'Revise' }));
    const selection = screen.getByRole('complementary', { name: 'Revision targets' });
    await fireEvent.click(screen.getByRole('button', { name: 'Whole section' }));
    client.setQueryData(
      studioKeys.track('t'),
      makeTrackDetail({
        id: 't',
        library_project_id: 'p',
        current_plan: plan,
        current_lyrics: lyricsV2,
      }),
    );
    await fireEvent.click(within(selection).getByRole('button', { name: 'Continue' }));
    const revised = await screen.findByRole('dialog', { name: 'Plan with AI' });

    expect(await within(revised).findByText('Targets from lyrics v1')).toBeTruthy();
    expect(
      await within(revised).findByText(
        "The track's current lyrics changed. Your targets still apply to the version you selected (v1).",
      ),
    ).toBeTruthy();
    client.clear();
  });

  it('Write lyrics with AI from a result whose plan is not cached labels that plan after one fetch', async () => {
    const result = makeRun({
      id: 'run-plan-result',
      track_id: 't',
      kind: 'plan',
      status: 'succeeded',
      result_plan_version_id: 'plan-result',
    });
    const resultPlan = makePlanVersion({
      id: 'plan-result',
      track_id: 't',
      version_number: 7,
    });
    const deepLink = pageValue('t');
    deepLink.url.searchParams.set('run', result.id);
    state.setPage?.(deepLink);
    let versionRequests = 0;
    server.use(
      http.get(`${BASE}/v1/studio/runs/run-plan-result`, () => HttpResponse.json(result)),
      http.get(`${BASE}/v1/studio/versions/plan-result`, () => {
        versionRequests++;
        return HttpResponse.json(resultPlan);
      }),
      http.put(`${BASE}/v1/studio/tracks/t/current`, () => HttpResponse.json({})),
    );
    const client = show();

    await fireEvent.click(await screen.findByRole('button', { name: 'Use this plan' }));
    await screen.findByRole('button', { name: 'Write lyrics with AI' });
    await fireEvent.click(await screen.findByRole('button', { name: 'Write lyrics with AI' }));
    const dialog = await screen.findByRole('dialog', { name: 'Plan with AI' });
    expect(await within(dialog).findByText('For plan v7')).toBeTruthy();
    expect(versionRequests).toBe(1);
    client.clear();
  });

  it('Continue in the selection bar is disabled with the in-progress title while a run is active', async () => {
    const plan = makePlanVersion({
      id: 'plan-current',
      track_id: 't',
      content: {
        title: 'Song',
        instrumental: false,
        references: [],
        sections: [{ id: 'verse', kind: 'verse', label: 'Verse' }],
      },
    });
    const lyrics = makeLyricsVersion({
      id: 'lyrics-current',
      track_id: 't',
      based_on_plan_version_id: plan.id,
      content: { language: 'en', sections: [{ section_id: 'verse', lines: [{ text: 'A line' }] }] },
    });
    const active = makeRun({ id: 'run-active-selection', track_id: 't', status: 'running' });
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t`, () =>
        HttpResponse.json(
          makeTrackDetail({
            id: 't',
            library_project_id: 'p',
            current_plan: plan,
            current_lyrics: lyrics,
          }),
        ),
      ),
      http.get(`${BASE}/v1/studio/runs/run-active-selection`, () => HttpResponse.json(active)),
    );
    const client = show();
    await fireEvent.click(await screen.findByRole('button', { name: 'AI' }));
    const form = await screen.findByRole('dialog', { name: 'Plan with AI' });
    await fireEvent.click(within(form).getByRole('button', { name: 'Revise' }));
    const selection = screen.getByRole('complementary', { name: 'Revision targets' });
    await fireEvent.click(screen.getByRole('button', { name: 'Whole section' }));

    server.use(http.get(`${BASE}/v1/studio/tracks/t/runs`, () => runsPage([active])));
    await client.refetchQueries({ queryKey: studioKeys.runs('t') });
    const continueButton = within(selection).getByRole('button', {
      name: 'Continue',
    }) as HTMLButtonElement;
    await waitFor(() => expect(continueButton.disabled).toBe(true));
    expect(continueButton.title).toBe('A run is in progress.');
    await fireEvent.click(continueButton);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('complementary', { name: 'Revision targets' })).toBeTruthy();
    client.clear();
  });

  it('Try again on a run without a local snapshot opens a fresh form with a notice', async () => {
    const plan = makePlanVersion({ id: 'plan-current', track_id: 't' });
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t`, () =>
        HttpResponse.json(
          makeTrackDetail({
            id: 't',
            library_project_id: 'p',
            current_plan: plan,
            current_plan_version_id: plan.id,
          }),
        ),
      ),
    );
    const forms = getRunForms('user-1', 't');
    forms.lyrics.brief = 'Keep my current draft';
    forms.lyrics.language = 'fr';
    const client = show();
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t/runs`, () =>
        runsPage([
          makeRun({
            id: 'run-from-another-device',
            track_id: 't',
            kind: 'lyrics',
            status: 'failed',
          }),
        ]),
      ),
    );

    const card = await waitFor(() => {
      const element = document.querySelector<HTMLElement>(
        '[data-run-id="run-from-another-device"]',
      );
      expect(element).toBeTruthy();
      return element!;
    });
    await fireEvent.click(within(card).getByRole('button', { name: 'Try again' }));
    const dialog = await screen.findByRole('dialog', { name: 'Plan with AI' });

    expect(
      within(dialog).getByText(
        "This run's inputs aren't available on this device. Check the form before you submit.",
      ),
    ).toBeTruthy();
    expect(dialog.querySelector<HTMLTextAreaElement>('#run-lyrics-brief')?.value).toBe(
      'Keep my current draft',
    );
    expect(dialog.querySelector<HTMLInputElement>('#run-lyrics-language')?.value).toBe('fr');
    client.clear();
  });

  it('Try again on a run without a snapshot enters selection mode instead', async () => {
    const plan = makePlanVersion({
      id: 'plan-current',
      track_id: 't',
      content: {
        title: 'Song',
        instrumental: false,
        references: [],
        sections: [{ id: 'verse', kind: 'verse', label: 'Verse' }],
      },
    });
    const lyrics = makeLyricsVersion({
      id: 'lyrics-current',
      track_id: 't',
      based_on_plan_version_id: plan.id,
      content: { language: 'en', sections: [{ section_id: 'verse', lines: [{ text: 'A line' }] }] },
    });
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t`, () =>
        HttpResponse.json(
          makeTrackDetail({
            id: 't',
            library_project_id: 'p',
            current_plan: plan,
            current_lyrics: lyrics,
          }),
        ),
      ),
    );
    const forms = getRunForms('user-1', 't');
    forms.revise_lyrics.instruction = 'Keep my current revision draft';
    const client = show();
    server.use(
      http.get(`${BASE}/v1/studio/tracks/t/runs`, () =>
        runsPage([
          makeRun({ id: 'remote-revise', track_id: 't', kind: 'revise_lyrics', status: 'failed' }),
        ]),
      ),
    );

    const card = await waitFor(() => {
      const element = document.querySelector<HTMLElement>('[data-run-id="remote-revise"]');
      expect(element).toBeTruthy();
      return element!;
    });
    await fireEvent.click(within(card).getByRole('button', { name: 'Try again' }));

    const bar = screen.getByRole('complementary', { name: 'Revision targets' });
    expect(within(bar).getByRole('status').textContent).toContain(
      "This run's inputs aren't available on this device.",
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(forms.revise_lyrics.instruction).toBe('Keep my current revision draft');
    expect(screen.getByRole('button', { name: 'Whole section' })).toBeTruthy();
    client.clear();
  });

  it("switching track shows that track's runs and forms", async () => {
    const track = (id: string, title: string) =>
      makeTrackDetail({ id, library_project_id: 'p', title });
    const finished = (id: string, trackId: string, price: number) =>
      makeRun({ id, track_id: trackId, status: 'succeeded', stage: null, price_tokens: price });
    server.use(
      http.get(`${BASE}/v1/studio/projects/p/tracks`, () =>
        HttpResponse.json([
          makeTrack({ id: 'a', library_project_id: 'p', title: 'Track A' }),
          makeTrack({ id: 'b', library_project_id: 'p', title: 'Track B', position: 1 }),
        ]),
      ),
      http.get(`${BASE}/v1/studio/tracks/a`, () => HttpResponse.json(track('a', 'Track A'))),
      http.get(`${BASE}/v1/studio/tracks/b`, () => HttpResponse.json(track('b', 'Track B'))),
      http.get(`${BASE}/v1/studio/tracks/a/runs`, () => runsPage([finished('run-a', 'a', 11)])),
      http.get(`${BASE}/v1/studio/tracks/b/runs`, () => runsPage([finished('run-b', 'b', 22)])),
      http.get(`${BASE}/v1/studio/artists`, () => HttpResponse.json(emptyRuns)),
    );
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    state.setPage?.(pageValue('a'));
    render(QueryHarness, {
      props: {
        component: TrackPageLayoutHarness as Component<object>,
        componentProps: {},
        client,
      },
    });
    const runIds = () =>
      Array.from(document.querySelectorAll<HTMLElement>('[data-run-id]')).map(
        (card) => card.dataset.runId,
      );
    const openPlanBrief = async () => {
      await fireEvent.click(await screen.findByRole('button', { name: 'AI' }));
      return (await screen.findByLabelText('Brief')) as HTMLTextAreaElement;
    };
    const closeSheet = () =>
      fireEvent.click(
        within(screen.getByRole('dialog', { name: 'Plan with AI' })).getByRole('button', {
          name: 'Cancel',
        }),
      );
    const switchTo = async (id: 'a' | 'b') => {
      state.setPage?.(pageValue(id));
      await screen.findByRole('heading', { name: id === 'a' ? 'Track A' : 'Track B' });
      await waitFor(() => expect(runIds()).toEqual([`run-${id}`]));
    };

    await waitFor(() => expect(runIds()).toEqual(['run-a']));
    await fireEvent.input(await openPlanBrief(), { target: { value: 'Brief for A' } });
    await closeSheet();

    await switchTo('b');
    const briefB = await openPlanBrief();
    expect(briefB.value).toBe('');
    await fireEvent.input(briefB, { target: { value: 'Brief for B' } });
    await closeSheet();

    await switchTo('a');
    expect((await openPlanBrief()).value).toBe('Brief for A');
    client.clear();
  });

  it('switching track resets the Suno panel and stops playback', async () => {
    const audio = makeTrackAudio({
      id: 'audio-a',
      track_id: 'a',
      is_current: true,
      asset: makeAudioMediaObject('audio-a'),
    });
    setSunoMockState(
      makeSunoConnection({
        connected: true,
        status: 'active',
        scopes: 'library:read download',
        can_generate: true,
      }),
    );
    const generationA = makeSunoGeneration({
      id: 'generation-a',
      track_id: 'a',
      plan_version_id: null,
      lyrics_version_id: null,
      songs: [
        makeSunoSongVersion({
          id: 'song-a',
          generation_id: 'generation-a',
          title: 'Suno result A',
        }),
      ],
    });
    const generationB = makeSunoGeneration({
      id: 'generation-b',
      track_id: 'b',
      plan_version_id: null,
      lyrics_version_id: null,
      songs: [
        makeSunoSongVersion({
          id: 'song-b',
          generation_id: 'generation-b',
          title: 'Suno result B',
        }),
      ],
    });
    server.use(
      http.get(`${BASE}/v1/studio/projects/p/tracks`, () =>
        HttpResponse.json([
          makeTrack({ id: 'a', library_project_id: 'p', title: 'Track A' }),
          makeTrack({ id: 'b', library_project_id: 'p', title: 'Track B', position: 1 }),
        ]),
      ),
      http.get(`${BASE}/v1/studio/tracks/a`, () =>
        HttpResponse.json(
          makeTrackDetail({
            id: 'a',
            library_project_id: 'p',
            title: 'Track A',
            current_audio_version_id: audio.id,
            current_audio: audio,
          }),
        ),
      ),
      http.get(`${BASE}/v1/studio/tracks/b`, () =>
        HttpResponse.json(makeTrackDetail({ id: 'b', library_project_id: 'p', title: 'Track B' })),
      ),
      http.get(`${BASE}/v1/studio/tracks/:trackId/audio`, () =>
        HttpResponse.json({ items: [audio], limit: 30, has_more: false, next_cursor: null }),
      ),
      http.get(`${BASE}/v1/studio/tracks/:trackId/runs`, () =>
        HttpResponse.json({ items: [], limit: 10, has_more: false, next_cursor: null }),
      ),
      http.get(`${BASE}/v1/studio/tracks/:trackId/suno-generations`, ({ params }) =>
        HttpResponse.json({
          items: params.trackId === 'a' ? [generationA] : [generationB],
          limit: 20,
          has_more: false,
          next_cursor: null,
        }),
      ),
    );
    const restoreMediaStubs = installMediaElementStubs();
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    try {
      state.setPage?.(pageValue('a'));
      render(QueryHarness, {
        props: {
          component: TrackPageLayoutHarness as Component<object>,
          componentProps: {},
          client,
        },
      });
      const play = await screen.findByRole('button', { name: 'Play audio' });
      await screen.findByText('Suno result A');
      const audioElement = document.querySelector('audio')!;
      await fireEvent.click(play);
      expect(audioElement.paused).toBe(false);

      await fireEvent.click(screen.getAllByRole('button', { name: 'Add audio' })[0]);
      const dialog = screen.getByRole('dialog', { name: 'Add audio to this track' });
      await fireEvent.input(within(dialog).getByLabelText('Label (optional)'), {
        target: { value: 'Unsaved take' },
      });

      state.setPage?.(pageValue('b'));
      await screen.findByRole('heading', { name: 'Track B' });
      await screen.findByText('Suno result B');
      expect(screen.queryByText('Suno result A')).toBeNull();
      expect(audioElement.paused).toBe(true);
      expect(screen.queryByRole('dialog', { name: 'Add audio to this track' })).toBeNull();

      await fireEvent.click(screen.getAllByRole('button', { name: 'Add audio' })[0]);
      expect((screen.getByLabelText('Label (optional)') as HTMLInputElement).value).toBe('');
      client.clear();
    } finally {
      client.clear();
      restoreMediaStubs();
    }
  });

  it('?compose=plan opens the plan sheet', async () => {
    state.setPage?.(pageValue('t', true));
    const client = show();

    expect(await screen.findByRole('heading', { name: 'Plan with AI' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Plan' }).getAttribute('aria-pressed')).toBe('true');
    client.clear();
  });

  it('?compose=plan toasts while a run is active', async () => {
    state.setPage?.(pageValue('t', true));
    server.use(
      http.get(`${BASE}/v1/studio/runs/active-compose-run`, () =>
        HttpResponse.json(makeRun({ id: 'active-compose-run', track_id: 't', status: 'running' })),
      ),
    );
    const client = show(() =>
      runsPage([makeRun({ id: 'active-compose-run', track_id: 't', status: 'running' })]),
    );

    await waitFor(() => expect(get(toasts)).toHaveLength(1));
    expect(get(toasts)[0]).toMatchObject({
      type: 'info',
      message: 'A run is in progress. Your brief is waiting under AI.',
    });
    expect(screen.queryByRole('heading', { name: 'Plan with AI' })).toBeNull();
    client.clear();
  });

  it('?compose=plan toasts when runs are off', async () => {
    state.setPage?.(pageValue('t', true));
    const client = show(() =>
      HttpResponse.json(
        { error: 'not_found', message: 'Unavailable', status_code: 404 },
        { status: 404 },
      ),
    );

    await waitFor(() => expect(get(toasts)).toHaveLength(1));
    expect(get(toasts)[0]).toMatchObject({
      type: 'info',
      message: "AI runs aren't available right now. Your brief is kept for this session.",
    });
    expect(screen.queryByRole('heading', { name: 'Plan with AI' })).toBeNull();
    client.clear();
  });

  it('compose state does not carry to another track', async () => {
    const trackB = makeTrackDetail({
      id: 'track-b-compose',
      library_project_id: 'p',
      title: 'Second song',
    });
    server.use(
      http.get(`${BASE}/v1/studio/tracks/${trackB.id}`, () => HttpResponse.json(trackB)),
      http.get(`${BASE}/v1/studio/tracks/${trackB.id}/runs`, () => runsPage([])),
    );
    const client = show();
    await screen.findByRole('heading', { name: 'Song' });
    await screen.findByRole('button', { name: 'AI' });
    state.setPage?.(pageValue('t', true));
    expect(await screen.findByRole('heading', { name: 'Plan with AI' })).toBeTruthy();

    state.setPage?.(pageValue(trackB.id));
    expect(await screen.findByRole('heading', { name: 'Second song' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Plan with AI' })).toBeNull();
    client.clear();
  });
});

it('a rename that finishes after a switch only toasts on failure', async () => {
  let release!: () => void;
  let started!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const requested = new Promise<void>((resolve) => {
    started = resolve;
  });
  server.use(
    http.get(`${BASE}/v1/studio/tracks/:trackId/runs`, () =>
      HttpResponse.json({ items: [], limit: 10, has_more: false, next_cursor: null }),
    ),
    http.get(`${BASE}/v1/studio/projects/p`, () =>
      HttpResponse.json(makeProjectProfile({ library_project_id: 'p', name: 'Release' })),
    ),
    http.get(`${BASE}/v1/studio/projects/p/tracks`, () =>
      HttpResponse.json([
        makeTrack({ id: 'a', library_project_id: 'p', title: 'Track A' }),
        makeTrack({ id: 'b', library_project_id: 'p', title: 'Track B', position: 1 }),
      ]),
    ),
    http.get(`${BASE}/v1/studio/tracks/a`, () =>
      HttpResponse.json(makeTrackDetail({ id: 'a', library_project_id: 'p', title: 'Track A' })),
    ),
    http.get(`${BASE}/v1/studio/tracks/b`, () =>
      HttpResponse.json(makeTrackDetail({ id: 'b', library_project_id: 'p', title: 'Track B' })),
    ),
    http.patch(`${BASE}/v1/studio/tracks/a`, async () => {
      started();
      await gate;
      return HttpResponse.json(
        { error: 'server_error', message: 'failed', status_code: 500 },
        { status: 500 },
      );
    }),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  state.setPage?.(pageValue('a'));
  render(QueryHarness, {
    props: {
      component: TrackPageLayoutHarness as Component<object>,
      componentProps: {},
      client,
    },
  });
  await screen.findByRole('heading', { name: 'Track A' });
  await fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
  await fireEvent.input(await screen.findByRole('textbox', { name: 'Rename' }), {
    target: { value: 'Track A draft' },
  });
  await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await requested;

  state.setPage?.(pageValue('b'));
  await screen.findByRole('heading', { name: 'Track B' });
  release();
  await waitFor(() => expect(get(toasts).at(-1)?.type).toBe('error'));
  expect(screen.queryByRole('textbox', { name: 'Rename' })).toBeNull();
  expect(screen.queryByText('Could not save. Please try again.')).toBeNull();
  expect(get(toasts).at(-1)?.message).toContain('Could not save');
  client.clear();
});
