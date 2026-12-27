import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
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
import { timelineQueryOptions } from '$lib/queries/studioTimelines';
import { versionQueryOptions } from '$lib/queries/studioVersions';
import { timelineDraftStore } from '$lib/studio/timeline/timelineDraftStore';
import TimelinePage from './TimelinePage.svelte';
import * as m from '$paraglide/messages';

const state = vi.hoisted(() => ({
  setPage: undefined as ((value: { url: URL }) => void) | undefined,
}));
const browserPropertyNames = ['userAgent', 'canShare', 'share'] as const;
const originalBrowserProperties = new Map(
  browserPropertyNames.map((name) => [name, Object.getOwnPropertyDescriptor(navigator, name)]),
);
const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
vi.mock('$app/stores', async () => {
  const { writable } = await import('svelte/store');
  const page = writable({
    url: new URL('http://localhost/projects/project-a/tracks/track-a/audio/audio-a/timeline'),
  });
  state.setPage = (value) => page.set(value);
  return { page };
});
vi.mock('$app/navigation', () => ({ goto: vi.fn(), beforeNavigate: vi.fn() }));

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
      `http://localhost/projects/project-a/tracks/track-a/audio/audio-a/timeline${query}`,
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
        componentProps: {
          projectId: 'project-a',
          trackId: 'track-a',
          audioId: 'audio-a',
          userId: 'user-a',
        },
        client,
      },
    }),
  };
}

/** Three sections: a verse without timed lines, a chorus as Suno aligned it, an untimed outro. */
function installSong() {
  const song = (id: string, kind: 'verse' | 'chorus' | 'outro') => ({ ...section, id, kind });
  const songPlan = makePlanVersion({
    ...plan,
    content: {
      ...plan.content,
      sections: [
        song('section-a', 'verse'),
        song('section-b', 'chorus'),
        song('section-c', 'outro'),
      ],
    },
  });
  const songLyrics = makeLyricsVersion({
    ...lyrics,
    content: {
      language: 'en',
      sections: [
        {
          section_id: 'section-a',
          lines: [{ text: 'First line' }, { text: 'Second line' }, { text: 'Third line' }],
        },
        { section_id: 'section-b', lines: [{ text: 'Chorus one' }, { text: 'Chorus two' }] },
      ],
    },
  });
  server.use(
    http.get(`${BASE}/v1/studio/versions/:version_id`, ({ params }) =>
      HttpResponse.json(params.version_id === plan.id ? songPlan : songLyrics),
    ),
    http.get(`${BASE}/v1/studio/timelines/timeline-suno`, () =>
      HttpResponse.json({
        ...timelines[1],
        content: {
          sections: [
            { section_id: 'section-a', start_ms: 0, end_ms: 60_000 },
            { section_id: 'section-b', start_ms: 60_000, end_ms: 120_000 },
          ],
          lines: [
            {
              section_id: 'section-b',
              line_index: 0,
              start_ms: 70_000,
              end_ms: 80_000,
              words: [{ text: 'Chorus', start_ms: 70_000, end_ms: 79_000, inferred: false }],
            },
          ],
        },
      }),
    ),
  );
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);

/** A draft of the first version, whose verse starts at `startMs`. */
const storedDraft = (startMs: number, savedAt = '2026-12-01T10:00:00.000Z') => ({
  savedAt,
  base: { id: timelines[0]!.id, versionNumber: timelines[0]!.version_number },
  links: { planVersionId: 'plan-a', lyricsVersionId: 'lyrics-a' },
  doc: { sections: [{ section_id: 'section-a', start_ms: startMs, end_ms: 180_000 }], lines: [] },
});

async function openEditor() {
  const mounted = mount('?version=timeline-suno');
  await screen.findByText('First line');
  await waitFor(() => expect(button(m.studio_timeline_edit()).disabled).toBe(false));
  await fireEvent.click(button(m.studio_timeline_edit()));
  return mounted;
}

const nudgeStart = () =>
  fireEvent.click(
    button(m.studio_timeline_nudge({ edge: m.studio_timeline_section_start(), amount: '10' })),
  );

async function discardEdits() {
  await fireEvent.click(button(m.studio_editor_discard()));
  const dialog = await screen.findByRole('dialog', { name: m.studio_timeline_discard_title() });
  await fireEvent.click(within(dialog).getByRole('button', { name: m.studio_editor_discard() }));
}

/** Five seconds a step. */
async function seekForward(steps: number) {
  for (let step = 0; step < steps; step += 1)
    await fireEvent.keyDown(window, { key: 'ArrowRight' });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

beforeEach(() => {
  clearToasts();
  vi.mocked(goto).mockClear();
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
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
  timelineDraftStore.remove('user-a', 'audio-a');
  server.resetHandlers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const name of browserPropertyNames) {
    const descriptor = originalBrowserProperties.get(name);
    if (descriptor) Object.defineProperty(navigator, name, descriptor);
    else Reflect.deleteProperty(navigator, name);
  }
  if (originalMatchMedia) Object.defineProperty(window, 'matchMedia', originalMatchMedia);
  else Reflect.deleteProperty(window, 'matchMedia');
});

function stubIOSFileSharing() {
  let shareCount = 0;
  const filenames: string[] = [];
  const share = vi.fn(async (data: ShareData) => {
    shareCount += 1;
    const file = data.files?.[0];
    if (file) filenames.push(file.name);
    if (shareCount === 1) throw new DOMException('Activation expired', 'NotAllowedError');
  });
  Object.defineProperty(navigator, 'userAgent', {
    configurable: true,
    value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15',
  });
  Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
  Object.defineProperty(navigator, 'share', { configurable: true, value: share });
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (media: string) => ({
      matches: media === '(pointer: coarse)',
      media,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    }),
  });
  return { share, filenames };
}

describe('TimelinePage', () => {
  it('saves on top of the version editing started from after the requested version changes', async () => {
    let body: Record<string, unknown> | undefined;
    const created = makeTimeline({
      id: 'timeline-created',
      track_id: 'track-a',
      audio_version_id: 'audio-a',
      version_number: 3,
      parent_id: 'timeline-suno',
      is_current: true,
      content: {
        sections: [{ section_id: 'section-a', start_ms: 10, end_ms: 180_000 }],
        lines: [
          { section_id: 'section-a', line_index: 0, start_ms: 1000, end_ms: 5000, words: [] },
        ],
      },
    });
    server.use(
      http.post(`${BASE}/v1/studio/audio/audio-a/timelines`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    mount('?version=timeline-suno');
    await screen.findByText('First line');
    await fireEvent.click(screen.getByRole('button', { name: m.studio_timeline_edit() }));
    await fireEvent.click(
      screen.getByRole('button', {
        name: m.studio_timeline_nudge({ edge: m.studio_timeline_section_start(), amount: '10' }),
      }),
    );

    state.setPage?.({
      url: new URL(
        'http://localhost/projects/project-a/tracks/track-a/audio/audio-a/timeline?version=timeline-user',
      ),
    });
    await fireEvent.click(screen.getByRole('button', { name: m.studio_save() }));

    await waitFor(() => expect(body).toBeDefined());
    expect(body).toMatchObject({ parent_id: 'timeline-suno', make_current: true });
    expect((body?.content as { sections: { start_ms: number }[] }).sections[0]?.start_ms).toBe(10);
  });

  it('creates a timeline from the plan without a parent', async () => {
    let body: Record<string, unknown> | undefined;
    const created = makeTimeline({
      id: 'timeline-created',
      track_id: 'track-a',
      audio_version_id: 'audio-a',
      version_number: 1,
      is_current: true,
      content: { sections: [{ section_id: 'section-a', start_ms: 0, end_ms: 180_000 }], lines: [] },
    });
    server.use(
      http.get(`${BASE}/v1/studio/audio/audio-a/timelines`, () =>
        HttpResponse.json({ items: [], limit: 50, has_more: false, next_cursor: null }),
      ),
      http.get(`${BASE}/v1/studio/versions/:version_id`, ({ params }) =>
        HttpResponse.json(params.version_id === plan.id ? plan : lyrics),
      ),
      http.post(`${BASE}/v1/studio/audio/audio-a/timelines`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    mount();
    const createButton = await screen.findByRole('button', { name: m.studio_timeline_create() });
    await waitFor(() => expect((createButton as HTMLButtonElement).disabled).toBe(false));
    await fireEvent.click(createButton);
    await fireEvent.click(screen.getByRole('button', { name: m.studio_save() }));
    await waitFor(() => expect(body).toBeDefined());
    expect(body?.parent_id).toBeNull();
  });

  it('waits for the linked lyrics before enabling Create timeline', async () => {
    const gate = deferred<void>();
    const started = deferred<void>();
    server.use(
      http.get(`${BASE}/v1/studio/audio/audio-a/timelines`, () =>
        HttpResponse.json({ items: [], limit: 50, has_more: false, next_cursor: null }),
      ),
      http.get(`${BASE}/v1/studio/versions/:version_id`, async ({ params }) => {
        if (params.version_id === lyrics.id) {
          started.resolve();
          await gate.promise;
          return HttpResponse.json(lyrics);
        }
        return HttpResponse.json(plan);
      }),
    );
    mount();
    await started.promise;
    const create = await screen.findByRole('button', { name: m.studio_timeline_create() });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    gate.resolve();
    await waitFor(() => expect((create as HTMLButtonElement).disabled).toBe(false));
  });

  it('keeps edits made while saving on top of the new version', async () => {
    const gate = deferred<void>();
    const started = deferred<void>();
    const created = makeTimeline({
      id: 'timeline-created',
      track_id: 'track-a',
      audio_version_id: 'audio-a',
      version_number: 3,
      parent_id: 'timeline-suno',
      content: {
        sections: [{ section_id: 'section-a', start_ms: 10, end_ms: 180_000 }],
        lines: [
          { section_id: 'section-a', line_index: 0, start_ms: 1000, end_ms: 5000, words: [] },
        ],
      },
    });
    server.use(
      http.post(`${BASE}/v1/studio/audio/audio-a/timelines`, async () => {
        started.resolve();
        await gate.promise;
        return HttpResponse.json(created, { status: 201 });
      }),
    );
    mount('?version=timeline-suno');
    await screen.findByText('First line');
    await fireEvent.click(screen.getByRole('button', { name: m.studio_timeline_edit() }));
    const nudge = screen.getByRole('button', {
      name: m.studio_timeline_nudge({ edge: m.studio_timeline_section_start(), amount: '10' }),
    });
    await fireEvent.click(nudge);
    await fireEvent.click(screen.getByRole('button', { name: m.studio_save() }));
    await started.promise;
    await fireEvent.click(nudge);
    gate.resolve();
    await waitFor(() => expect(screen.getByRole('button', { name: m.studio_save() })).toBeTruthy());
    expect(screen.getByText(m.studio_editor_unsaved())).toBeTruthy();
    expect(
      get(toasts).some((toast) => toast.message === m.studio_timeline_saved_newer({ number: '3' })),
    ).toBe(true);
  });

  it('stores the latest edit when closing', async () => {
    mount('?version=timeline-suno');
    await screen.findByText('First line');
    await fireEvent.click(screen.getByRole('button', { name: m.studio_timeline_edit() }));
    await fireEvent.click(
      screen.getByRole('button', {
        name: m.studio_timeline_nudge({ edge: m.studio_timeline_section_start(), amount: '10' }),
      }),
    );
    await fireEvent.click(screen.getByRole('button', { name: m.studio_editor_close() }));
    expect(timelineDraftStore.load('user-a', 'audio-a')?.doc.sections[0]?.start_ms).toBe(10);
  });

  it('offers, resumes, and discards device drafts', async () => {
    const draft = {
      savedAt: new Date().toISOString(),
      base: { id: 'timeline-suno', versionNumber: 2 },
      links: { planVersionId: 'plan-a', lyricsVersionId: 'lyrics-a' },
      doc: {
        sections: [{ section_id: 'section-a', start_ms: 10, end_ms: 180_000 }],
        lines: [
          { section_id: 'section-a', line_index: 0, start_ms: 1000, end_ms: 5000, words: [] },
        ],
      },
    };
    timelineDraftStore.save('user-a', 'audio-a', draft);
    mount('?version=timeline-suno');
    const resume = await screen.findByRole('button', { name: m.studio_timeline_draft_resume() });
    await fireEvent.click(resume);
    expect(await screen.findByText(m.studio_timeline_editing({ number: '2' }))).toBeTruthy();
    expect(timelineDraftStore.load('user-a', 'audio-a')).toMatchObject(draft);

    await fireEvent.click(screen.getByRole('button', { name: m.studio_editor_discard() }));
    const dialog = await screen.findByRole('dialog', { name: m.studio_timeline_discard_title() });
    await fireEvent.click(within(dialog).getByRole('button', { name: m.studio_editor_discard() }));
    expect(timelineDraftStore.load('user-a', 'audio-a')).toBeNull();
  });

  it('offers only Discard when a stored draft belongs to different song links', async () => {
    timelineDraftStore.save('user-a', 'audio-a', {
      savedAt: new Date().toISOString(),
      base: null,
      links: { planVersionId: 'plan-other', lyricsVersionId: 'lyrics-a' },
      doc: { sections: [{ section_id: 'section-a', start_ms: 0, end_ms: 180_000 }], lines: [] },
    });
    mount();
    expect(await screen.findByText(m.studio_timeline_draft_unusable())).toBeTruthy();
    expect(screen.queryByRole('button', { name: m.studio_timeline_draft_resume() })).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: m.studio_editor_discard() }));
    expect(
      await screen.findByRole('dialog', { name: m.studio_timeline_discard_title() }),
    ).toBeTruthy();
  });

  it('clears its stored draft after a save finishes after leaving', async () => {
    const gate = deferred<void>();
    const started = deferred<void>();
    server.use(
      http.post(`${BASE}/v1/studio/audio/audio-a/timelines`, async () => {
        started.resolve();
        await gate.promise;
        return HttpResponse.json(
          makeTimeline({
            id: 'timeline-late',
            track_id: 'track-a',
            audio_version_id: 'audio-a',
            version_number: 3,
            parent_id: 'timeline-suno',
            content: {
              sections: [{ section_id: 'section-a', start_ms: 10, end_ms: 180_000 }],
              lines: [],
            },
          }),
          { status: 201 },
        );
      }),
    );
    const mounted = mount('?version=timeline-suno');
    await screen.findByText('First line');
    await fireEvent.click(screen.getByRole('button', { name: m.studio_timeline_edit() }));
    await fireEvent.click(
      screen.getByRole('button', {
        name: m.studio_timeline_nudge({ edge: m.studio_timeline_section_start(), amount: '10' }),
      }),
    );
    await fireEvent.click(screen.getByRole('button', { name: m.studio_save() }));
    await started.promise;
    expect(timelineDraftStore.load('user-a', 'audio-a')).not.toBeNull();
    mounted.unmount();
    gate.resolve();
    await waitFor(() => expect(timelineDraftStore.load('user-a', 'audio-a')).toBeNull());
  });

  it('saves separately after confirming that the base version was deleted', async () => {
    let requests = 0;
    let secondBody: Record<string, unknown> | undefined;
    server.use(
      http.post(`${BASE}/v1/studio/audio/audio-a/timelines`, async ({ request }) => {
        requests += 1;
        if (requests === 1) {
          return HttpResponse.json(
            { error: 'timeline_not_found', message: 'Gone', status_code: 404 },
            { status: 404 },
          );
        }
        secondBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          makeTimeline({
            id: 'timeline-separate',
            track_id: 'track-a',
            audio_version_id: 'audio-a',
            version_number: 3,
            parent_id: null,
          }),
          { status: 201 },
        );
      }),
    );
    mount('?version=timeline-suno');
    await screen.findByText('First line');
    await fireEvent.click(screen.getByRole('button', { name: m.studio_timeline_edit() }));
    await fireEvent.click(
      screen.getByRole('button', {
        name: m.studio_timeline_nudge({ edge: m.studio_timeline_section_start(), amount: '10' }),
      }),
    );
    await fireEvent.click(screen.getByRole('button', { name: m.studio_save() }));
    const dialog = await screen.findByRole('dialog', {
      name: m.studio_timeline_base_missing_title(),
    });
    await fireEvent.click(within(dialog).getByRole('button', { name: m.studio_save() }));
    await waitFor(() => expect(secondBody).toBeDefined());
    expect(secondBody?.parent_id).toBeNull();
    expect(requests).toBe(2);
  });

  it('keeps invalid typed time visible and blocks Save and Ctrl+S', async () => {
    let posts = 0;
    server.use(
      http.post(`${BASE}/v1/studio/audio/audio-a/timelines`, () => {
        posts += 1;
        return HttpResponse.json(
          { error: 'server_error', message: 'failed', status_code: 500 },
          { status: 500 },
        );
      }),
    );
    mount('?version=timeline-suno');
    await screen.findByText('First line');
    await fireEvent.click(screen.getByRole('button', { name: m.studio_timeline_edit() }));
    await fireEvent.click(
      screen.getByRole('button', {
        name: m.studio_timeline_nudge({ edge: m.studio_timeline_section_start(), amount: '10' }),
      }),
    );
    const input = screen.getByLabelText(m.studio_timeline_section_start()) as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'bad time' } });
    await fireEvent.click(screen.getByRole('button', { name: m.studio_save() }));
    expect(input.value).toBe('bad time');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(input);
    await fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    expect(posts).toBe(0);
  });

  it('taps paused at the playhead, undoes the last tap, and handles T while the button has focus', async () => {
    mount('?version=timeline-suno');
    await screen.findByText('First line');
    await fireEvent.click(screen.getByRole('button', { name: m.studio_timeline_edit() }));
    await fireEvent.click(screen.getByRole('button', { name: m.studio_timeline_untime_lines() }));
    await fireEvent.click(screen.getByRole('button', { name: m.studio_timeline_tap() }));
    const tap = await screen.findByRole('button', { name: m.studio_timeline_tap_next() });
    await waitFor(() => expect(document.activeElement).toBe(tap));
    await fireEvent.keyDown(tap, { key: 'ArrowRight', code: 'ArrowRight' });
    expect(screen.getByText('0:05.00 / 3:00.00')).toBeTruthy();
    await fireEvent.keyDown(tap, { key: 't', code: 'KeyT' });
    expect(screen.getAllByText('Second line')).toHaveLength(2);
    // In the panel and in the coverage above the timeline.
    expect(
      screen.getAllByText(m.studio_timeline_lines_timed({ timed: '1', total: '2' })),
    ).toHaveLength(2);
    await fireEvent.click(screen.getByRole('button', { name: m.studio_timeline_tap_undo() }));
    expect(screen.getByText('0:03.00 / 3:00.00')).toBeTruthy();
    const tapAgain = screen.getByRole('button', { name: m.studio_timeline_tap_next() });
    tapAgain.focus();
    await fireEvent.keyDown(tapAgain, { key: 't', code: 'KeyT' });
    await fireEvent.keyDown(tapAgain, { key: 'ArrowRight', code: 'ArrowRight' });
    await fireEvent.keyDown(tapAgain, { key: 't', code: 'KeyT' });
    expect(screen.getByText(m.studio_timeline_tap_done())).toBeTruthy();
    expect(
      screen.getByText(m.studio_timeline_lines_timed({ timed: '2', total: '2' })),
    ).toBeTruthy();
  });

  it.each([
    ['timeline_limit_reached', 409, 'limit'],
    ['audio_has_no_plan', 409, 'links'],
    ['audio_version_not_found', 404, 'gone'],
    ['document_invalid', 422, 'invalid'],
    ['server_error', 500, 'generic'],
  ] as const)('shows the right save failure for %s', async (code, status, messageKind) => {
    const expected = {
      limit: m.studio_timeline_save_limit(),
      links: m.studio_timeline_links_changed(),
      gone: m.studio_timeline_audio_gone(),
      invalid: m.studio_timeline_save_invalid(),
      generic: m.studio_timeline_save_error(),
    }[messageKind];
    server.use(
      http.post(`${BASE}/v1/studio/audio/audio-a/timelines`, () =>
        HttpResponse.json(
          {
            error: code,
            message: 'Failed',
            status_code: status,
            ...(code === 'document_invalid'
              ? { detail: { issues: [{ path: 'sections[0]', code: 'section_order' }] } }
              : {}),
          },
          { status },
        ),
      ),
    );
    mount('?version=timeline-suno');
    await screen.findByText('First line');
    await fireEvent.click(screen.getByRole('button', { name: m.studio_timeline_edit() }));
    await fireEvent.click(
      screen.getByRole('button', {
        name: m.studio_timeline_nudge({ edge: m.studio_timeline_section_start(), amount: '10' }),
      }),
    );
    await fireEvent.click(screen.getByRole('button', { name: m.studio_save() }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(expected);
    // In the save bar, which stays on screen, not at the end of a long page.
    expect(alert.parentElement).toBe(
      screen.getByRole('button', { name: m.studio_save() }).parentElement,
    );
  });

  it('closes without a new version when the server has the same times', async () => {
    server.use(
      http.post(`${BASE}/v1/studio/audio/audio-a/timelines`, () =>
        HttpResponse.json(
          { error: 'timeline_unchanged', message: 'Same', status_code: 409 },
          { status: 409 },
        ),
      ),
    );
    await openEditor();
    await nudgeStart();
    await fireEvent.click(button(m.studio_save()));
    await waitFor(() =>
      expect(get(toasts).map((toast) => toast.message)).toContain(
        m.studio_timeline_save_unchanged({ number: '2' }),
      ),
    );
    expect(await screen.findByRole('button', { name: m.studio_timeline_edit() })).toBeTruthy();
    expect(timelineDraftStore.load('user-a', 'audio-a')).toBeNull();
  });

  it('keeps the edits when a refetch fails', async () => {
    const { client } = await openEditor();
    await nudgeStart();
    const failed = () =>
      HttpResponse.json(
        { error: 'server_error', message: 'Failed', status_code: 500 },
        { status: 500 },
      );
    server.use(
      http.get(`${BASE}/v1/studio/audio/audio-a`, failed),
      http.get(`${BASE}/v1/studio/audio/audio-a/timelines`, failed),
      http.get(`${BASE}/v1/studio/timelines/:timeline_id`, failed),
      http.get(`${BASE}/v1/studio/versions/:version_id`, failed),
    );
    await client.refetchQueries();
    expect(field(m.studio_timeline_section_start()).value).toBe('0:00.010');
    expect(button(m.studio_save()).disabled).toBe(false);
  });

  it('asks nothing when a save fails after leaving because its base was deleted', async () => {
    const gate = deferred<void>();
    const started = deferred<void>();
    server.use(
      http.post(`${BASE}/v1/studio/audio/audio-a/timelines`, async () => {
        started.resolve();
        await gate.promise;
        return HttpResponse.json(
          { error: 'timeline_not_found', message: 'Gone', status_code: 404 },
          { status: 404 },
        );
      }),
    );
    const mounted = await openEditor();
    await nudgeStart();
    await fireEvent.click(button(m.studio_save()));
    await started.promise;
    mounted.unmount();
    gate.resolve();
    await waitFor(() =>
      expect(get(toasts).map((toast) => toast.message)).toEqual([m.studio_timeline_save_error()]),
    );
    expect(timelineDraftStore.load('user-a', 'audio-a')).not.toBeNull();
  });

  it('allows Create timeline when the lyrics arrive before the plan', async () => {
    const gate = deferred<void>();
    server.use(
      http.get(`${BASE}/v1/studio/audio/audio-a/timelines`, () =>
        HttpResponse.json({ items: [], limit: 50, has_more: false, next_cursor: null }),
      ),
      http.get(`${BASE}/v1/studio/versions/:version_id`, async ({ params }) => {
        if (params.version_id === lyrics.id) return HttpResponse.json(lyrics);
        await gate.promise;
        return HttpResponse.json(plan);
      }),
    );
    const { client } = mount();
    const create = await screen.findByRole<HTMLButtonElement>('button', {
      name: m.studio_timeline_create(),
    });
    await waitFor(() =>
      expect(client.getQueryData(versionQueryOptions(lyrics.id).queryKey)).toBeTruthy(),
    );
    expect(create.disabled).toBe(true);
    gate.resolve();
    await waitFor(() => expect(create.disabled).toBe(false));
  });

  it('uses the playhead where it is now', async () => {
    installSong();
    await openEditor();
    await fireEvent.click(button(m.studio_timeline_edit_section({ section: 'Verse' })));
    const setEnd = button(
      `${m.studio_timeline_section_end()}: ${m.studio_timeline_set_playhead()}`,
    );
    await seekForward(4);
    await fireEvent.click(setEnd);
    expect(field(m.studio_timeline_section_end()).value).toBe('0:20.000');
    await seekForward(4);
    await fireEvent.click(setEnd);
    expect(field(m.studio_timeline_section_end()).value).toBe('0:40.000');

    await fireEvent.click(button(m.studio_timeline_edit_section({ section: 'Outro' })));
    expect(button(m.studio_timeline_start_here()).disabled).toBe(true);
    await seekForward(20);
    expect(button(m.studio_timeline_start_here()).disabled).toBe(false);
    await fireEvent.click(button(m.studio_timeline_start_here()));
    expect(field(m.studio_timeline_section_start()).value).toBe('2:20.000');
  });

  it('keeps the section it taps in', async () => {
    installSong();
    await openEditor();
    const chorus = m.studio_timeline_edit_section({ section: 'Chorus' });
    await fireEvent.click(button(m.studio_timeline_edit_section({ section: 'Verse' })));
    await fireEvent.click(button(m.studio_timeline_tap()));
    await seekForward(1);
    await fireEvent.click(button(m.studio_timeline_tap_next()));
    expect(screen.queryByRole('button', { name: chorus })).toBeNull();
    await fireEvent.keyDown(window, { key: 'Escape' });
    expect(button(chorus)).toBeTruthy();
  });

  it('finishes a section in a second go', async () => {
    installSong();
    await openEditor();
    await fireEvent.click(button(m.studio_timeline_edit_section({ section: 'Verse' })));
    await fireEvent.click(button(m.studio_timeline_tap()));
    await seekForward(2);
    await fireEvent.click(button(m.studio_timeline_tap_next()));
    await seekForward(12);
    expect(screen.getByText(m.studio_timeline_tap_over({ count: '2' }))).toBeTruthy();

    await fireEvent.click(button(m.studio_timeline_tap_again()));
    expect(screen.getByText('0:08.10 / 3:00.00')).toBeTruthy();
    expect(
      screen.getByText(m.studio_timeline_lines_timed({ timed: '1', total: '3' })),
    ).toBeTruthy();
    await fireEvent.click(button(m.studio_timeline_tap_next()));
    // Too close to the first line: the tap lands at the earliest time that line leaves.
    expect(
      screen.getByText(m.studio_timeline_lines_timed({ timed: '2', total: '3' })),
    ).toBeTruthy();
    await fireEvent.keyDown(window, { key: 'Escape' });
    expect(button(m.studio_timeline_tap()).disabled).toBe(false);
  });

  it('forgets an invalid time once the boundary moves in another way', async () => {
    await openEditor();
    await nudgeStart();
    await nudgeStart();
    const start = field(m.studio_timeline_section_start());
    await fireEvent.input(start, { target: { value: 'bad time' } });
    await fireEvent.blur(start);
    expect(start.getAttribute('aria-invalid')).toBe('true');
    await fireEvent.click(button(m.studio_timeline_undo()));
    expect(start.value).toBe('0:00.010');
    expect(start.getAttribute('aria-invalid')).toBeNull();
    expect(button(m.studio_save()).disabled).toBe(false);
  });

  it('closes with an invalid time and keeps the applied edits', async () => {
    await openEditor();
    await nudgeStart();
    await fireEvent.input(field(m.studio_timeline_section_start()), {
      target: { value: 'bad time' },
    });
    await fireEvent.click(button(m.studio_editor_close()));
    expect(screen.queryByRole('button', { name: m.studio_save() })).toBeNull();
    expect(timelineDraftStore.load('user-a', 'audio-a')?.doc.sections[0]?.start_ms).toBe(10);
  });

  it('takes its shortcuts from a Cyrillic layout and leaves Ctrl+Shift+Z alone', async () => {
    let posts = 0;
    server.use(
      http.post(`${BASE}/v1/studio/audio/audio-a/timelines`, () => {
        posts += 1;
        return HttpResponse.json(
          { error: 'server_error', message: 'Failed', status_code: 500 },
          { status: 500 },
        );
      }),
    );
    await openEditor();
    await nudgeStart();
    await nudgeStart();
    const start = field(m.studio_timeline_section_start());
    await fireEvent.keyDown(window, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true });
    expect(start.value).toBe('0:00.020');
    await fireEvent.keyDown(window, { key: 'я', code: 'KeyZ', ctrlKey: true });
    expect(start.value).toBe('0:00.010');
    await fireEvent.keyDown(window, { key: 'ы', code: 'KeyS', ctrlKey: true });
    await waitFor(() => expect(posts).toBe(1));
  });

  describe('while a draft is being resumed', () => {
    const resumeButton = () => button(m.studio_timeline_draft_resume());

    /** A draft on a version that isn't cached, so Resume waits until `gate` opens. */
    async function resumeSlowly(respond = () => HttpResponse.json(timelines[0]!)) {
      const gate = deferred<void>();
      const started = deferred<void>();
      server.use(
        http.get(`${BASE}/v1/studio/timelines/${timelines[0]!.id}`, async () => {
          started.resolve();
          await gate.promise;
          return respond();
        }),
      );
      timelineDraftStore.save('user-a', 'audio-a', storedDraft(20));
      const mounted = mount('?version=timeline-suno');
      await screen.findByText('First line');
      await fireEvent.click(
        await screen.findByRole('button', { name: m.studio_timeline_draft_resume() }),
      );
      await started.promise;
      return {
        ...mounted,
        async finish() {
          gate.resolve();
          const query = timelineQueryOptions('track-a', timelines[0]!.id).queryKey;
          await waitFor(() =>
            expect(mounted.client.getQueryState(query)?.fetchStatus).toBe('idle'),
          );
          await new Promise((done) => setTimeout(done, 20));
        },
      };
    }

    it('shows that it is working and starts once', async () => {
      const { finish } = await resumeSlowly();
      expect(resumeButton().disabled).toBe(true);
      expect(resumeButton().getAttribute('aria-busy')).toBe('true');
      await finish();
      expect(field(m.studio_timeline_section_start()).value).toBe('0:00.020');
    });

    it('keeps the edits made after discarding the draft', async () => {
      const { finish } = await resumeSlowly();
      await discardEdits();
      await fireEvent.click(button(m.studio_timeline_edit()));
      await nudgeStart();
      await finish();
      expect(field(m.studio_timeline_section_start()).value).toBe('0:00.010');
      expect(screen.getByText(m.studio_timeline_editing({ number: '2' }))).toBeTruthy();
    });

    it('stays closed after discarding the draft, and says nothing if loading fails', async () => {
      const { finish } = await resumeSlowly(() =>
        HttpResponse.json(
          { error: 'server_error', message: 'Failed', status_code: 500 },
          { status: 500 },
        ),
      );
      await discardEdits();
      await finish();
      expect(button(m.studio_timeline_edit())).toBeTruthy();
      expect(get(toasts)).toEqual([]);
    });

    it('offers a newer draft from another tab instead of the one it was loading', async () => {
      const { finish } = await resumeSlowly();
      timelineDraftStore.save('user-a', 'audio-a', storedDraft(30, '2026-12-02T10:00:00.000Z'));
      document.dispatchEvent(new Event('visibilitychange'));
      await finish();
      expect(screen.queryByRole('button', { name: m.studio_save() })).toBeNull();
      expect(timelineDraftStore.load('user-a', 'audio-a')?.doc.sections[0]?.start_ms).toBe(30);
      expect(resumeButton().disabled).toBe(false);
    });

    it('stays usable when loading the base fails', async () => {
      const { finish } = await resumeSlowly(() =>
        HttpResponse.json(
          { error: 'server_error', message: 'Failed', status_code: 500 },
          { status: 500 },
        ),
      );
      await finish();
      expect(get(toasts)).toHaveLength(1);
      expect(resumeButton().disabled).toBe(false);
    });
  });

  it('takes the banner away when another tab has removed the draft', async () => {
    timelineDraftStore.save('user-a', 'audio-a', storedDraft(20));
    mount('?version=timeline-suno');
    await screen.findByText('First line');
    const resume = await screen.findByRole('button', { name: m.studio_timeline_draft_resume() });
    timelineDraftStore.remove('user-a', 'audio-a');
    await fireEvent.click(resume);
    expect(screen.queryByRole('button', { name: m.studio_timeline_draft_resume() })).toBeNull();
    expect(button(m.studio_timeline_edit())).toBeTruthy();
  });

  it.each(['timeline', 'empty'] as const)(
    'offers a draft that another window has just stored instead of replacing it (%s)',
    async (page) => {
      if (page === 'empty')
        server.use(
          http.get(`${BASE}/v1/studio/audio/audio-a/timelines`, () =>
            HttpResponse.json({ items: [], limit: 50, has_more: false, next_cursor: null }),
          ),
        );
      mount();
      const name = page === 'empty' ? m.studio_timeline_create() : m.studio_timeline_edit();
      const start = await screen.findByRole<HTMLButtonElement>('button', { name });
      await waitFor(() => expect(start.disabled).toBe(false));
      timelineDraftStore.save('user-a', 'audio-a', storedDraft(20));
      await fireEvent.click(start);
      expect(screen.queryByRole('button', { name: m.studio_save() })).toBeNull();
      expect(button(m.studio_timeline_draft_resume())).toBeTruthy();
      expect(timelineDraftStore.load('user-a', 'audio-a')).toEqual(storedDraft(20));
    },
  );

  describe('when the device first refuses the draft on Close', () => {
    /** The store refuses writes from now on, as with a full quota. */
    function refuseWrites() {
      let available = true;
      vi.spyOn(timelineDraftStore, 'available', 'get').mockImplementation(() => available);
      vi.spyOn(timelineDraftStore, 'save').mockImplementation(() => {
        available = false;
        return false;
      });
    }

    async function closeWithoutStorage() {
      await openEditor();
      await nudgeStart();
      refuseWrites();
      await fireEvent.click(button(m.studio_editor_close()));
      return screen.findByRole('dialog', { name: m.studio_editor_leave_title() });
    }

    it('asks, and Stay keeps the edits', async () => {
      const dialog = await closeWithoutStorage();
      await fireEvent.click(within(dialog).getByRole('button', { name: m.studio_editor_stay() }));
      expect(field(m.studio_timeline_section_start()).value).toBe('0:00.010');
      expect(button(m.studio_save()).disabled).toBe(false);
      expect(screen.getByText(m.studio_editor_storage_unavailable())).toBeTruthy();
    });

    it('closes after confirming', async () => {
      const dialog = await closeWithoutStorage();
      await fireEvent.click(within(dialog).getByRole('button', { name: m.studio_editor_leave() }));
      expect(screen.queryByRole('button', { name: m.studio_save() })).toBeNull();
      expect(button(m.studio_timeline_edit())).toBeTruthy();
    });

    it('closes without asking when nothing changed', async () => {
      await openEditor();
      refuseWrites();
      await fireEvent.click(button(m.studio_editor_close()));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(button(m.studio_timeline_edit())).toBeTruthy();
    });
  });

  describe('when a save finishes while the user goes on', () => {
    async function saveSlowly(respond: () => Response = () => HttpResponse.json(saved)) {
      const gate = deferred<void>();
      const started = deferred<void>();
      server.use(
        http.post(`${BASE}/v1/studio/audio/audio-a/timelines`, async () => {
          started.resolve();
          await gate.promise;
          return respond();
        }),
      );
      await openEditor();
      await nudgeStart();
      await fireEvent.click(button(m.studio_save()));
      await started.promise;
      return async () => {
        gate.resolve();
        await waitFor(() => expect(get(toasts)).toHaveLength(1));
      };
    }
    const saved = makeTimeline({
      ...timelines[1],
      id: 'timeline-saved',
      version_number: 3,
      parent_id: 'timeline-suno',
    });

    it('keeps a time that is still being typed', async () => {
      const finish = await saveSlowly();
      const start = field(m.studio_timeline_section_start());
      await fireEvent.input(start, { target: { value: '0:0' } });
      await finish();
      expect(field(m.studio_timeline_section_start()).value).toBe('0:0');
    });

    it('keeps a tap session', async () => {
      const finish = await saveSlowly();
      await fireEvent.click(button(m.studio_timeline_tap()));
      await finish();
      expect(button(m.studio_timeline_tap_next())).toBeTruthy();
    });

    it.each([
      ['Close', () => fireEvent.click(button(m.studio_editor_close()))],
      ['Discard', discardEdits],
    ])('shows the saved version after %s', async (_name, leave) => {
      const finish = await saveSlowly();
      server.use(
        http.get(`${BASE}/v1/studio/audio/audio-a/timelines`, () =>
          HttpResponse.json({ items: [saved], limit: 50, has_more: false, next_cursor: null }),
        ),
      );
      await nudgeStart();
      await finish();
      expect(goto).not.toHaveBeenCalled();
      await leave();
      expect(vi.mocked(goto).mock.calls.map(([url]) => String(url))).toEqual([
        expect.stringContaining('version=timeline-saved'),
      ]);
    });

    it('keeps newer edits when the server already has the saved times', async () => {
      const finish = await saveSlowly(() =>
        HttpResponse.json(
          { error: 'timeline_unchanged', message: 'Same', status_code: 409 },
          { status: 409 },
        ),
      );
      await nudgeStart();
      await finish();
      expect(field(m.studio_timeline_section_start()).value).toBe('0:00.020');
    });
  });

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

  it('offers a fresh tap when sharing needs one', async () => {
    const { share, filenames } = stubIOSFileSharing();
    let exportRequests = 0;
    server.use(
      http.get(`${BASE}/v1/studio/timelines/:timeline_id/exports/:format`, () => {
        exportRequests += 1;
        return HttpResponse.json({
          timeline_id: 'timeline-suno',
          format: 'lrc',
          text: '[00:01.00]First line\n',
          warnings: [{ code: 'untimed_lines', count: 1 }],
        });
      }),
    );
    mount();
    await screen.findByText(m.studio_timeline_suno_draft_help());

    await fireEvent.click(
      screen.getByRole('button', { name: m.studio_timeline_actions({ number: '2' }) }),
    );
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_timeline_export_lrc() }));

    const dialog = await screen.findByRole('dialog', { name: m.studio_timeline_export_ready() });
    expect(dialog.textContent).toContain(
      m.studio_timeline_export_ready_help({ filename: 'First track - v3 - t2.lrc' }),
    );
    expect(exportRequests).toBe(1);
    await fireEvent.click(within(dialog).getByRole('button', { name: m.common_save() }));

    await waitFor(() => {
      expect(share).toHaveBeenCalledTimes(2);
      expect(exportRequests).toBe(1);
      expect(get(toasts).some((toast) => toast.message === m.studio_timeline_export_saved())).toBe(
        true,
      );
      expect(
        get(toasts).some(
          (toast) => toast.message === m.studio_timeline_untimed_lines({ count: '1' }),
        ),
      ).toBe(true);
    });
    expect(filenames).toEqual(['First track - v3 - t2.lrc', 'First track - v3 - t2.lrc']);
  });

  it('a failed export names the export', async () => {
    server.use(
      http.get(`${BASE}/v1/studio/timelines/:timeline_id/exports/:format`, () =>
        HttpResponse.json(
          { error: 'server_error', message: 'Failed', status_code: 500 },
          { status: 500 },
        ),
      ),
    );
    mount();
    await screen.findByText(m.studio_timeline_suno_draft_help());

    await fireEvent.click(
      screen.getByRole('button', { name: m.studio_timeline_actions({ number: '2' }) }),
    );
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_timeline_export_lrc() }));

    await waitFor(() => {
      expect(get(toasts).some((toast) => toast.message === m.studio_timeline_export_error())).toBe(
        true,
      );
    });
    expect(get(toasts).some((toast) => toast.message === m.studio_timeline_action_error())).toBe(
      false,
    );
  });

  it('shows and clears the preparing toast, including on unmount', async () => {
    const firstGate = deferred<void>();
    const firstStarted = deferred<void>();
    const secondGate = deferred<void>();
    const secondStarted = deferred<void>();
    let exportRequests = 0;
    server.use(
      http.get(`${BASE}/v1/studio/timelines/:timeline_id/exports/:format`, async () => {
        exportRequests += 1;
        if (exportRequests === 1) {
          firstStarted.resolve();
          await firstGate.promise;
        } else {
          secondStarted.resolve();
          await secondGate.promise;
        }
        return HttpResponse.json({
          timeline_id: 'timeline-suno',
          format: 'lrc',
          text: '[00:01.00]First line\n',
          warnings: [],
        });
      }),
    );
    const mounted = mount();
    await screen.findByText(m.studio_timeline_suno_draft_help());

    const startExport = async () => {
      await fireEvent.click(
        screen.getByRole('button', { name: m.studio_timeline_actions({ number: '2' }) }),
      );
      await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_timeline_export_lrc() }));
    };
    await startExport();
    await firstStarted.promise;
    await waitFor(() =>
      expect(
        get(toasts).some((toast) => toast.message === m.studio_timeline_export_preparing()),
      ).toBe(true),
    );
    firstGate.resolve();
    await waitFor(() =>
      expect(
        get(toasts).some((toast) => toast.message === m.studio_timeline_export_preparing()),
      ).toBe(false),
    );

    await startExport();
    await secondStarted.promise;
    await waitFor(() =>
      expect(
        get(toasts).some((toast) => toast.message === m.studio_timeline_export_preparing()),
      ).toBe(true),
    );
    mounted.unmount();
    await waitFor(() =>
      expect(
        get(toasts).some((toast) => toast.message === m.studio_timeline_export_preparing()),
      ).toBe(false),
    );
    secondGate.resolve();
    expect(exportRequests).toBe(2);
  });

  it('shows a deleted audio state with a link back to the track', async () => {
    server.resetHandlers();
    installHandlers({ audioGone: true });
    mount();
    expect(await screen.findByText(m.studio_timeline_audio_gone())).toBeTruthy();
    expect(
      screen.getByRole('link', { name: m.studio_timeline_back_to_track() }).getAttribute('href'),
    ).toBe('/projects/project-a/tracks/track-a');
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
    expect(button(m.studio_timeline_edit()).disabled).toBe(true);
    expect(banner.closest('[role="status"]')).toBeTruthy();
    expect(banner.closest('[role="status"]')?.querySelector('a')?.getAttribute('href')).toBe(
      '/projects/project-a/tracks/track-a',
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
        '/projects/project-a/tracks/track-a/audio/audio-a/timeline',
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
        'http://localhost/projects/project-a/tracks/track-a/audio/audio-a/timeline?version=timeline-user',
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
