import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { Component, ComponentProps } from 'svelte';
import { http, HttpResponse } from 'msw';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import {
  makeLyricsVersion,
  makePlanVersion,
  makeRun,
  makeTrack,
  makeTrackDetail,
} from '../../../../mocks/factories/studio';
import { makeUserProfile } from '../../../../mocks/factories/user';
import { activityStore } from '$lib/activity/activityStore';
import { studioKeys, studioScopes } from '$lib/queries/studio';
import { runKeys, upsertRunFromEvent } from '$lib/queries/studioRuns';
import { EventStreamService } from '$lib/services/eventStream';
import { clearAuth, setAuth } from '$lib/stores/auth';
import { setEventStreamStatus } from '$lib/stores/eventStream';
import { clearAllRunFormsForTesting, getRunForms } from '$lib/studio/runForms.svelte';
import { notifyRunFinished } from '$lib/studio/runTransitions';
import RunResultSheet from './RunResultSheet.svelte';

type Props = ComponentProps<typeof RunResultSheet>;
type Run = ReturnType<typeof makeRun>;

const plan = makePlanVersion({
  id: 'plan-v2',
  version_number: 2,
  content: {
    title: 'Song',
    instrumental: false,
    references: [],
    sections: [{ id: 'verse', kind: 'verse', label: 'Opening verse' }],
  },
});

const lyrics = makeLyricsVersion({
  id: 'lyrics-v3',
  version_number: 3,
  based_on_plan_version_id: 'plan-v2',
  content: { language: 'en', sections: [{ section_id: 'verse', lines: [{ text: 'A new line' }] }] },
});

const planRun = (overrides: Partial<Run> = {}) =>
  makeRun({
    id: 'run-1',
    track_id: 't',
    kind: 'plan',
    status: 'succeeded',
    stage: null,
    revision: 4,
    result_plan_version_id: 'plan-v2',
    finished_at: '2026-11-01T00:00:00Z',
    ...overrides,
  });

const lyricsRun = () =>
  planRun({ kind: 'lyrics', result_plan_version_id: null, result_lyrics_version_id: 'lyrics-v3' });

let client: QueryClient;

beforeEach(() => {
  client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryDelay: 0 },
      mutations: { retry: false },
    },
  });
});

afterEach(() => {
  cleanup();
  client.clear();
  clearAllRunFormsForTesting();
  clearAuth();
  setEventStreamStatus('disconnected');
  localStorage.clear();
});

/** Serves the run and both result versions, and records every change of the current pair. */
function serve(run: Run): Array<Record<string, unknown>> {
  const currentWrites: Array<Record<string, unknown>> = [];
  server.use(
    http.get(`${BASE}/v1/studio/runs/run-1`, () => HttpResponse.json(run)),
    http.get(`${BASE}/v1/studio/versions/plan-v2`, () => HttpResponse.json(plan)),
    http.get(`${BASE}/v1/studio/versions/lyrics-v3`, () => HttpResponse.json(lyrics)),
    http.put(`${BASE}/v1/studio/tracks/t/current`, async ({ request }) => {
      currentWrites.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.json(makeTrack({ id: 't', library_project_id: 'p' }));
    }),
  );
  return currentWrites;
}

function mount(overrides: Partial<Props> = {}) {
  const props: Props = {
    runId: 'run-1',
    projectId: 'p',
    trackId: 't',
    artistId: null,
    forms: getRunForms('user-1', 't'),
    startBlocked: false,
    currentPlanVersionId: 'plan-v1',
    currentLyricsVersionId: 'lyrics-v1',
    onclose: vi.fn(),
    onunavailable: vi.fn(),
    onwriteLyrics: vi.fn(),
    ...overrides,
  };
  const harness = { component: RunResultSheet as unknown as Component<Props>, client };
  const view = render(QueryHarness<Props>, { props: { ...harness, componentProps: props } });
  return {
    ...view,
    props,
    update: (next: Partial<Props>) =>
      view.rerender({ ...harness, componentProps: { ...props, ...next } }),
  };
}

const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const findButton = async (name: string) =>
  (await screen.findByRole('button', { name })) as HTMLButtonElement;
const confirmation = () => screen.getByRole('dialog', { name: 'Use this result?' });

describe('a finished result', () => {
  it('a result opened after a terminal event shows the result and Use this plan', async () => {
    client.setQueryData(
      runKeys.run('run-1'),
      planRun({ status: 'running', revision: 3, result_plan_version_id: null }),
    );
    upsertRunFromEvent(client, {
      run_id: 'run-1',
      track_id: 't',
      kind: 'plan',
      status: 'succeeded',
      stage: null,
      revision: 4,
      error_code: null,
    });
    serve(planRun({ revision: 4 }));

    mount();

    expect(await screen.findByText('Opening verse')).toBeTruthy();
    expect(button('Use this plan').disabled).toBe(false);
  });

  it('opening an old finished run creates no Activity entry', async () => {
    setAuth(
      {
        accessToken: 'access',
        refreshToken: 'refresh',
        expiresAt: new Date(Date.now() + 900_000).toISOString(),
        contentCookieExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
      makeUserProfile({ id: 'user-1' }),
    );
    client.setQueryData(
      studioKeys.track('t'),
      makeTrackDetail({ id: 't', library_project_id: 'p', title: 'Song' }),
    );
    serve(planRun());
    // The session's announcer is listening, exactly as it is in the signed-in app.
    const service = new EventStreamService({ queryClient: client, userId: 'user-1' });

    try {
      mount();
      await screen.findByText('Opening verse');
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(activityStore.list('user-1')).toEqual([]);
      // The same listener does record a run that finishes now, so the empty list means something.
      notifyRunFinished({ id: 'run-live', track_id: 't', kind: 'plan', status: 'succeeded' });
      await waitFor(() =>
        expect(
          activityStore
            .list('user-1')
            .filter((entry) => entry.kind === 'studio_run')
            .map((entry) => entry.runId),
        ).toEqual(['run-live']),
      );
    } finally {
      service.dispose();
    }
  });
});

describe('deleted run results', () => {
  it('a succeeded plan run whose result was deleted shows the removed state', async () => {
    serve(planRun({ result_plan_version_id: null }));
    mount();

    expect(await screen.findByRole('heading', { name: 'This result was deleted' })).toBeTruthy();
    expect(screen.getByText(/The run itself is kept/u)).toBeTruthy();
    expect(screen.queryByText(/^Version v/u)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a succeeded lyrics run whose result was deleted shows the removed state', async () => {
    serve({ ...lyricsRun(), result_lyrics_version_id: null });
    mount();

    expect(await screen.findByRole('heading', { name: 'This result was deleted' })).toBeTruthy();
    expect(screen.getByText(/The run itself is kept/u)).toBeTruthy();
  });

  it('a revise_lyrics run whose unchanged result (the input version) was deleted shows the removed state', async () => {
    serve(
      planRun({
        kind: 'revise_lyrics',
        result_plan_version_id: null,
        result_lyrics_version_id: null,
      }),
    );
    mount();

    expect(await screen.findByRole('heading', { name: 'This result was deleted' })).toBeTruthy();
    expect(screen.getByText(/The run itself is kept/u)).toBeTruthy();
  });

  it('a result version that answers 404 shows the removed state, not the load error, and is fetched once', async () => {
    let reads = 0;
    serve(planRun());
    server.use(
      http.get(`${BASE}/v1/studio/versions/plan-v2`, () => {
        reads += 1;
        return HttpResponse.json(
          { error: 'not_found', message: 'deleted', status_code: 404 },
          { status: 404 },
        );
      }),
    );
    mount();

    expect(await screen.findByRole('heading', { name: 'This result was deleted' })).toBeTruthy();
    expect(screen.queryByText(/result could not be loaded/u)).toBeNull();
    expect(reads).toBe(1);
  });

  it('a succeeded run patched by an event without a result id shows loading until REST confirms', async () => {
    let finishRun!: (response: Response) => void;
    const responseGate = new Promise<Response>((resolve) => (finishRun = resolve));
    const eventPatched = planRun({ result_plan_version_id: null, revision: 4 });
    client.setQueryData(runKeys.run('run-1'), eventPatched);
    server.use(
      http.get(`${BASE}/v1/studio/runs/run-1`, async () => await responseGate),
      http.get(`${BASE}/v1/studio/versions/plan-v2`, () => HttpResponse.json(plan)),
    );
    mount();

    expect(await screen.findByRole('status')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'This result was deleted' })).toBeNull();
    finishRun(HttpResponse.json(planRun({ revision: 4 })));

    expect(await screen.findByText('Opening verse')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'This result was deleted' })).toBeNull();
  });

  it('the version label is not rendered without a loaded version', async () => {
    let finishVersion!: (response: Response) => void;
    const responseGate = new Promise<Response>((resolve) => (finishVersion = resolve));
    server.use(
      http.get(`${BASE}/v1/studio/runs/run-1`, () => HttpResponse.json(planRun())),
      http.get(`${BASE}/v1/studio/versions/plan-v2`, async () => await responseGate),
    );
    mount();

    await screen.findByRole('status');
    expect(screen.queryByText(/^Version v/u)).toBeNull();
    finishVersion(HttpResponse.json(plan));
    expect(await screen.findByText('Opening verse')).toBeTruthy();
  });

  it('the result load error offers a retry that refetches the version', async () => {
    let reads = 0;
    serve(planRun());
    server.use(
      http.get(`${BASE}/v1/studio/versions/plan-v2`, () => {
        reads += 1;
        return reads <= 2
          ? HttpResponse.json(
              { error: 'server_error', message: 'failed', status_code: 500 },
              { status: 500 },
            )
          : HttpResponse.json(plan);
      }),
    );
    mount();

    expect(await screen.findByText(/result could not be loaded/u)).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Opening verse')).toBeTruthy();
    expect(reads).toBe(3);
  });
});

describe('adoption', () => {
  it('the adoption confirmation receives focus and traps Tab', async () => {
    serve(planRun());
    mount();
    const opener = await findButton('Use this plan');
    opener.focus();
    await fireEvent.click(opener);

    const dialog = confirmation();
    const cancel = within(dialog).getByRole('button', { name: 'Cancel' });
    const confirm = within(dialog).getByRole('button', { name: 'Use result' });
    await waitFor(() => expect(document.activeElement).toBe(cancel));

    confirm.focus();
    await fireEvent.keyDown(confirm, { key: 'Tab' });
    expect(document.activeElement).toBe(cancel);
  });

  it('Escape closes only the confirmation and returns focus to Use this plan', async () => {
    serve(planRun());
    mount();
    const opener = await findButton('Use this plan');
    opener.focus();
    await fireEvent.click(opener);
    const cancel = within(confirmation()).getByRole('button', { name: 'Cancel' });
    await waitFor(() => expect(document.activeElement).toBe(cancel));

    await fireEvent.keyDown(cancel, { key: 'Escape' });

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Use this result?' })).toBeNull();
      expect(screen.getByRole('dialog', { name: 'Run result' })).toBeTruthy();
      expect(document.activeElement).toBe(opener);
    });
  });

  it('Cancel returns focus to the action that opened the confirmation', async () => {
    serve(planRun());
    mount();
    const opener = await findButton('Use this plan');
    opener.focus();
    await fireEvent.click(opener);
    const cancel = within(confirmation()).getByRole('button', { name: 'Cancel' });
    await waitFor(() => expect(document.activeElement).toBe(cancel));

    await fireEvent.click(cancel);

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Use this result?' })).toBeNull();
      expect(document.activeElement).toBe(opener);
    });
  });

  it('Use this plan with lyrics confirms and sends lyrics_version_id null', async () => {
    const writes = serve(planRun());
    mount();
    await fireEvent.click(await findButton('Use this plan'));

    expect(confirmation().textContent).toContain(
      'The current lyrics will be detached from this track.',
    );
    expect(writes).toEqual([]);
    await fireEvent.click(within(confirmation()).getByRole('button', { name: 'Use result' }));

    await waitFor(() =>
      expect(writes).toEqual([{ plan_version_id: 'plan-v2', lyrics_version_id: null }]),
    );
  });

  it('then offers Write lyrics for that plan', async () => {
    serve(planRun());
    const view = mount();
    await fireEvent.click(await findButton('Use this plan'));
    expect(screen.queryByRole('button', { name: 'Write lyrics with AI' })).toBeNull();
    await fireEvent.click(within(confirmation()).getByRole('button', { name: 'Use result' }));

    await fireEvent.click(await findButton('Write lyrics with AI'));

    expect(view.props.onwriteLyrics).toHaveBeenCalledWith('plan-v2');
    expect(button('Current').disabled).toBe(true);
  });

  it('Use these lyrics on another plan confirms the plan switch', async () => {
    const writes = serve(lyricsRun());
    mount();
    await fireEvent.click(await findButton('Use these lyrics'));

    expect(confirmation().textContent).toContain('This also switches the plan to v2');
    expect(writes).toEqual([]);
    await fireEvent.click(within(confirmation()).getByRole('button', { name: 'Use result' }));

    await waitFor(() =>
      expect(writes).toEqual([{ plan_version_id: 'plan-v2', lyrics_version_id: 'lyrics-v3' }]),
    );
  });

  it('adopts the pair shown in the confirmation', async () => {
    const writes = serve(lyricsRun());
    const view = mount();
    await fireEvent.click(await findButton('Use these lyrics'));
    confirmation();

    // The track's current plan moves while the confirmation is open.
    await view.update({ currentPlanVersionId: 'plan-v2' });
    await fireEvent.click(within(confirmation()).getByRole('button', { name: 'Use result' }));

    await waitFor(() =>
      expect(writes).toEqual([{ plan_version_id: 'plan-v2', lyrics_version_id: 'lyrics-v3' }]),
    );
  });

  it('adopt is disabled while another track write is pending', async () => {
    const writes = serve(planRun());
    mount({ currentLyricsVersionId: null });
    const adopt = await findButton('Use this plan');
    expect(adopt.disabled).toBe(false);

    let finishOtherWrite!: () => void;
    const otherWrite = client.getMutationCache().build(client, {
      scope: { id: studioScopes.track('t') },
      mutationFn: () => new Promise<void>((resolve) => (finishOtherWrite = resolve)),
    });
    const running = otherWrite.execute(undefined);

    await waitFor(() => expect(adopt.disabled).toBe(true));
    // Unlike a dispatched event, click() is dropped by a disabled button, as in a browser.
    adopt.click();
    finishOtherWrite();
    await running;

    await waitFor(() => expect(adopt.disabled).toBe(false));
    expect(writes).toEqual([]);
  });

  it('a write on another track does not block adoption', async () => {
    serve(planRun());
    mount({ currentLyricsVersionId: null });
    const adopt = await findButton('Use this plan');

    const otherWrite = client.getMutationCache().build(client, {
      scope: { id: studioScopes.track('another-track') },
      mutationFn: () => new Promise<void>(() => undefined),
    });
    void otherWrite.execute(undefined);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(adopt.disabled).toBe(false);
  });
});
