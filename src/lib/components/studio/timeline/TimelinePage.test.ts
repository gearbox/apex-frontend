import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { get } from 'svelte/store';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import { goto } from '$app/navigation';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { server } from '../../../../mocks/server';
import {
  makeLyricsVersion,
  makePlanVersion,
  makeTimeline,
  makeTrackAudio,
  makeTrackDetail,
} from '../../../../mocks/factories/studio';
import { toasts, clearToasts } from '$lib/stores/toasts';
import { studioKeys } from '$lib/queries/studio';
import TimelinePage from './TimelinePage.svelte';
import * as m from '$paraglide/messages';

const state = vi.hoisted(() => ({
  setPage: undefined as ((value: { url: URL }) => void) | undefined,
}));
vi.mock('$app/stores', async () => {
  const { writable } = await import('svelte/store');
  const page = writable({
    url: new URL('http://localhost/app/studio/project-a/tracks/track-a/audio/audio-a/timeline'),
  });
  state.setPage = (value) => page.set(value);
  return { page };
});
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

const section = { id: 'section-a', kind: 'verse', delivery: [], instrumental: false } as const;
const plan = makePlanVersion({
  id: 'plan-a',
  track_id: 'track-a',
  content: { title: 'First track', instrumental: false, references: [], sections: [section] },
});
const lyrics = makeLyricsVersion({
  id: 'lyrics-a',
  track_id: 'track-a',
  based_on_plan_version_id: 'plan-a',
  content: {
    language: 'en',
    sections: [
      { section_id: 'section-a', lines: [{ text: 'First line' }, { text: 'Second line' }] },
    ],
  },
});
const audio = makeTrackAudio({
  id: 'audio-a',
  track_id: 'track-a',
  version_number: 3,
  label: null,
  origin: 'suno',
  external: { provider: 'suno', ref: 'song-a' },
  plan_version_id: 'plan-a',
  lyrics_version_id: 'lyrics-a',
  timeline_count: 2,
});
const timelines = [
  makeTimeline({
    id: 'timeline-user',
    track_id: 'track-a',
    audio_version_id: 'audio-a',
    version_number: 1,
    origin: 'user',
    content: { sections: [{ section_id: 'section-a', start_ms: 0, end_ms: 180_000 }], lines: [] },
  }),
  makeTimeline({
    id: 'timeline-suno',
    track_id: 'track-a',
    audio_version_id: 'audio-a',
    version_number: 2,
    origin: 'aligner',
    is_complete: false,
    content: {
      sections: [{ section_id: 'section-a', start_ms: 0, end_ms: 180_000 }],
      lines: [{ section_id: 'section-a', line_index: 0, start_ms: 1000, end_ms: 5000, words: [] }],
    },
  }),
];

function installHandlers(
  options: {
    audioGone?: boolean;
    audioGoneAfterLoad?: boolean;
    audioErrorAfterLoad?: boolean;
    currentSummary?: boolean;
    deleteTimeline?: boolean;
  } = {},
) {
  let audioRequests = 0;
  let currentTimelineId = options.currentSummary ? 'timeline-suno' : null;
  server.use(
    http.get(`${BASE}/v1/studio/audio/audio-a`, () => {
      audioRequests += 1;
      return options.audioGone || (options.audioGoneAfterLoad && audioRequests > 1)
        ? HttpResponse.json(
            { error: 'audio_version_not_found', message: 'Gone', status_code: 404 },
            { status: 404 },
          )
        : options.audioErrorAfterLoad && audioRequests === 2
          ? HttpResponse.json(
              { error: 'server_error', message: 'Failed', status_code: 500 },
              { status: 500 },
            )
          : HttpResponse.json(audio);
    }),
    http.get(`${BASE}/v1/studio/tracks/track-a`, () =>
      HttpResponse.json(makeTrackDetail({ id: 'track-a', title: 'First track' })),
    ),
    http.get(`${BASE}/v1/studio/audio/audio-a/timelines`, () =>
      HttpResponse.json({
        items: timelines.map(({ content: _content, ...summary }) => ({
          ...summary,
          is_current: summary.id === currentTimelineId,
        })),
        limit: 50,
        has_more: false,
        next_cursor: null,
      }),
    ),
    http.get(`${BASE}/v1/studio/timelines/:timeline_id`, ({ params }) => {
      const timeline = timelines.find((item) => item.id === params.timeline_id);
      return timeline
        ? HttpResponse.json(timeline)
        : HttpResponse.json(
            { error: 'timeline_not_found', message: 'Gone', status_code: 404 },
            { status: 404 },
          );
    }),
    http.get(`${BASE}/v1/studio/versions/:version_id`, ({ params }) => {
      const version =
        params.version_id === plan.id ? plan : params.version_id === lyrics.id ? lyrics : null;
      return version
        ? HttpResponse.json(version)
        : HttpResponse.json(
            { error: 'not_found', message: 'Missing', status_code: 404 },
            { status: 404 },
          );
    }),
    http.put(`${BASE}/v1/studio/audio/audio-a/current-timeline`, async ({ request }) => {
      const body = (await request.json()) as { timeline_id: string | null };
      currentTimelineId = body.timeline_id;
      return HttpResponse.json({ ...audio, current_timeline_id: body.timeline_id });
    }),
    ...(options.deleteTimeline
      ? [
          http.delete(
            `${BASE}/v1/studio/timelines/:timeline_id`,
            () => new HttpResponse(null, { status: 204 }),
          ),
        ]
      : []),
  );
}

function mount(query = '') {
  state.setPage?.({
    url: new URL(
      `http://localhost/app/studio/project-a/tracks/track-a/audio/audio-a/timeline${query}`,
    ),
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return {
    client,
    ...render(QueryHarness, {
      props: {
        component: TimelinePage as Component<object>,
        componentProps: { projectId: 'project-a', trackId: 'track-a', audioId: 'audio-a' },
        client,
      },
    }),
  };
}

beforeEach(() => {
  clearToasts();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  installHandlers();
});

afterEach(() => {
  cleanup();
  server.resetHandlers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('TimelinePage', () => {
  it('falls back from an unknown version to the default aligner draft', async () => {
    mount('?version=missing');
    expect(await screen.findByText(m.studio_timeline_suno_draft_help())).toBeTruthy();
    expect(
      get(toasts).some((toast) => toast.message === m.studio_timeline_version_unavailable()),
    ).toBe(true);
  });

  it('keyboard transport leaves browser, link, and dialog keys alone', async () => {
    mount('?version=timeline-user');
    await screen.findByText('First line');
    await fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByText('0:05.00 / 3:00.00')).toBeTruthy();
    const playButton = screen.getByRole('button', { name: m.audio_play() });
    await fireEvent.keyDown(playButton, { key: 'ArrowRight' });
    expect(screen.getByText('0:05.00 / 3:00.00')).toBeTruthy();

    const browserBack = new KeyboardEvent('keydown', {
      key: 'ArrowLeft',
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(browserBack);
    expect(browserBack.defaultPrevented).toBe(false);
    expect(screen.getByText('0:05.00 / 3:00.00')).toBeTruthy();

    const backLink = screen.getByRole('link', { name: m.studio_timeline_back_to_track() });
    const space = new KeyboardEvent('keydown', {
      key: ' ',
      code: 'Space',
      bubbles: true,
      cancelable: true,
    });
    backLink.dispatchEvent(space);
    expect(space.defaultPrevented).toBe(false);
    expect(screen.getByRole('button', { name: m.audio_play() })).toBeTruthy();

    await fireEvent.click(
      screen.getByRole('button', { name: m.studio_timeline_versions({ count: '2' }) }),
    );
    const dialog = screen.getByRole('dialog');
    await fireEvent.keyDown(dialog, { key: 'ArrowRight' });
    expect(screen.getByText('0:05.00 / 3:00.00')).toBeTruthy();
  });

  it('shows a deleted audio state with a link back to the track', async () => {
    server.resetHandlers();
    installHandlers({ audioGone: true });
    mount();
    expect(await screen.findByText(m.studio_timeline_audio_gone())).toBeTruthy();
    expect(
      screen.getByRole('link', { name: m.studio_timeline_back_to_track() }).getAttribute('href'),
    ).toBe('/app/studio/project-a/tracks/track-a');
  });

  it('audio deleted while open shows the gone banner and disables actions', async () => {
    server.resetHandlers();
    installHandlers({ audioGoneAfterLoad: true });
    const mounted = mount('?version=timeline-suno');
    await screen.findByText('First line');
    await mounted.client.refetchQueries({
      queryKey: studioKeys.audioVersion('track-a', 'audio-a'),
    });

    const banner = await screen.findByText(m.studio_timeline_audio_gone());
    expect(banner.closest('[role="status"]')).toBeTruthy();
    expect(banner.closest('[role="status"]')?.querySelector('a')?.getAttribute('href')).toBe(
      '/app/studio/project-a/tracks/track-a',
    );
    expect(screen.getByText('First line')).toBeTruthy();
    expect(
      screen
        .getByRole('button', { name: m.studio_timeline_use_current() })
        .hasAttribute('disabled'),
    ).toBe(true);
    expect(
      screen
        .getByRole('button', { name: m.studio_timeline_actions({ number: '2' }) })
        .hasAttribute('disabled'),
    ).toBe(true);
    expect(
      screen
        .getByRole('button', { name: m.studio_timeline_versions({ count: '2' }) })
        .hasAttribute('disabled'),
    ).toBe(true);
  });

  it('audio refetch error keeps the page with Retry', async () => {
    server.resetHandlers();
    installHandlers({ audioErrorAfterLoad: true });
    const mounted = mount();
    await screen.findByText('First line');
    await mounted.client.refetchQueries({
      queryKey: studioKeys.audioVersion('track-a', 'audio-a'),
    });

    expect(await screen.findByText(m.studio_timeline_loading_error())).toBeTruthy();
    expect(screen.getByText('First line')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: m.common_retry() }));
    await waitFor(() => expect(screen.queryByText(m.studio_timeline_loading_error())).toBeNull());
    expect(screen.getByText('First line')).toBeTruthy();
  });

  it("uses the list's current flag for the Suno draft banner", async () => {
    server.resetHandlers();
    installHandlers({ currentSummary: true });
    mount('?version=timeline-suno');
    await screen.findByText('First line');
    expect(screen.queryByText(m.studio_timeline_suno_draft_help())).toBeNull();
  });

  it('deleting the shown version opens the default without an unavailable toast', async () => {
    vi.mocked(goto).mockClear();
    server.resetHandlers();
    installHandlers({ deleteTimeline: true });
    mount('?version=timeline-suno');
    await screen.findByText('First line');
    await fireEvent.click(
      screen.getByRole('button', { name: m.studio_timeline_actions({ number: '2' }) }),
    );
    await fireEvent.click(screen.getByRole('menuitem', { name: m.common_delete() }));
    const dialog = screen.getByRole('dialog', {
      name: m.studio_timeline_delete_title({ number: '2' }),
    });
    await fireEvent.click(dialog.querySelector('button:last-of-type')!);

    await waitFor(() =>
      expect(goto).toHaveBeenCalledWith(
        '/app/studio/project-a/tracks/track-a/audio/audio-a/timeline',
        { replaceState: true, keepFocus: true, noScroll: true },
      ),
    );
    expect(
      get(toasts).some((toast) => toast.message === m.studio_timeline_version_unavailable()),
    ).toBe(false);
  });

  it('a late delete keeps a newer version selection', async () => {
    let markDeleteStarted!: () => void;
    const deleteStarted = new Promise<void>((resolve) => {
      markDeleteStarted = resolve;
    });
    let releaseDelete!: () => void;
    const deleteGate = new Promise<void>((resolve) => {
      releaseDelete = resolve;
    });
    server.use(
      http.delete(`${BASE}/v1/studio/timelines/:timeline_id`, async () => {
        markDeleteStarted();
        await deleteGate;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    vi.mocked(goto).mockClear();
    mount('?version=timeline-suno');
    await screen.findByText('First line');
    await fireEvent.click(
      screen.getByRole('button', { name: m.studio_timeline_actions({ number: '2' }) }),
    );
    await fireEvent.click(screen.getByRole('menuitem', { name: m.common_delete() }));
    const dialog = screen.getByRole('dialog', {
      name: m.studio_timeline_delete_title({ number: '2' }),
    });
    await fireEvent.click(dialog.querySelector('button:last-of-type')!);
    await deleteStarted;

    state.setPage?.({
      url: new URL(
        'http://localhost/app/studio/project-a/tracks/track-a/audio/audio-a/timeline?version=timeline-user',
      ),
    });
    await waitFor(() =>
      expect(
        screen
          .getAllByText(m.studio_timeline_version({ number: '1' }))
          .some((element) => element.closest('li')?.getAttribute('aria-current') === 'true'),
      ).toBe(true),
    );

    releaseDelete();
    await waitFor(() =>
      expect(get(toasts).some((toast) => toast.message === m.studio_timeline_deleted())).toBe(true),
    );
    expect(goto).not.toHaveBeenCalled();
    expect(
      get(toasts).some((toast) => toast.message === m.studio_timeline_version_unavailable()),
    ).toBe(false);
  });

  it('retry skips the unlinked lyrics query', async () => {
    server.resetHandlers();
    installHandlers();
    let planRequests = 0;
    const requestedVersionIds: string[] = [];
    server.use(
      http.get(`${BASE}/v1/studio/audio/audio-a`, () =>
        HttpResponse.json({ ...audio, lyrics_version_id: null }),
      ),
      http.get(`${BASE}/v1/studio/versions/`, () => {
        requestedVersionIds.push('');
        return HttpResponse.json(
          { error: 'not_found', message: 'Missing', status_code: 404 },
          { status: 404 },
        );
      }),
      http.get(`${BASE}/v1/studio/versions/:version_id`, ({ params }) => {
        const versionId = String(params.version_id);
        requestedVersionIds.push(versionId);
        if (versionId === plan.id && planRequests++ === 0) {
          return HttpResponse.json(
            { error: 'server_error', message: 'Failed', status_code: 500 },
            { status: 500 },
          );
        }
        return versionId === plan.id
          ? HttpResponse.json(plan)
          : HttpResponse.json(
              { error: 'not_found', message: 'Missing', status_code: 404 },
              { status: 404 },
            );
      }),
    );
    mount('?version=timeline-user');
    await screen.findByText(m.studio_timeline_linked_version_error());
    await fireEvent.click(screen.getByRole('button', { name: m.common_retry() }));

    await waitFor(() => {
      expect(planRequests).toBe(2);
      expect(screen.queryByText(m.studio_timeline_linked_version_error())).toBeNull();
    });
    expect(requestedVersionIds).not.toContain('');
  });

  it('stop using toasts the cleared message', async () => {
    server.resetHandlers();
    installHandlers({ currentSummary: true });
    mount('?version=timeline-suno');
    await screen.findByText('First line');
    await fireEvent.click(
      screen.getByRole('button', { name: m.studio_timeline_actions({ number: '2' }) }),
    );
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_timeline_stop_using() }));

    await waitFor(() =>
      expect(
        get(toasts).some((toast) => toast.message === m.studio_timeline_current_cleared()),
      ).toBe(true),
    );
  });
});
