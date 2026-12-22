import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { get } from 'svelte/store';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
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

function installHandlers(options: { audioGone?: boolean } = {}) {
  server.use(
    http.get(`${BASE}/v1/studio/audio/audio-a`, () =>
      options.audioGone
        ? HttpResponse.json(
            { error: 'audio_version_not_found', message: 'Gone', status_code: 404 },
            { status: 404 },
          )
        : HttpResponse.json(audio),
    ),
    http.get(`${BASE}/v1/studio/tracks/track-a`, () =>
      HttpResponse.json(makeTrackDetail({ id: 'track-a', title: 'First track' })),
    ),
    http.get(`${BASE}/v1/studio/audio/audio-a/timelines`, () =>
      HttpResponse.json({
        items: timelines.map(({ content: _content, ...summary }) => summary),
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
  return render(QueryHarness, {
    props: {
      component: TimelinePage as Component<object>,
      componentProps: { projectId: 'project-a', trackId: 'track-a', audioId: 'audio-a' },
      client,
    },
  });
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

  it('uses keyboard transport without intercepting keys in a button', async () => {
    mount('?version=timeline-user');
    await screen.findByText('First line');
    await fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByText('0:05.00 / 3:00.00')).toBeTruthy();
    const playButton = screen.getByRole('button', { name: m.audio_play() });
    await fireEvent.keyDown(playButton, { key: 'ArrowRight' });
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
});
