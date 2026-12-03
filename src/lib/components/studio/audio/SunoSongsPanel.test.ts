import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { QueryClient, type InfiniteData } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { server } from '../../../../mocks/server';
import { ApiRequestError } from '$lib/api/errors';
import {
  makeCursorPage,
  makeSunoAccount,
  makeSunoGeneration,
  makeSunoImportOut,
  makeSunoSongVersion,
  makeTrackAudio,
  makeTrackDetail,
} from '../../../../mocks/factories/studio';
import { studioKeys } from '$lib/queries/studio';
import type { GenerationPage, SunoGeneration } from '$lib/queries/sunoGeneration';
import {
  SunoDownloadFlow,
  type SunoDownloadDeps,
  type SunoDownloadOutcome,
} from '$lib/studio/sunoDownloadFlow.svelte';
import * as m from '$paraglide/messages';

const mocks = vi.hoisted(() => ({
  addToast: vi.fn(),
  setPage: undefined as ((value: { url: URL }) => void) | undefined,
}));
vi.mock('$lib/stores/toasts', () => ({ addToast: mocks.addToast }));
vi.mock('$app/stores', async () => {
  const { writable } = await import('svelte/store');
  const initial = { url: new URL('http://localhost/app/studio/project-a/tracks/track-a') };
  const page = writable(initial);
  mocks.setPage = (value) => page.set(value);
  return { page };
});

import SunoSongsPanel from './SunoSongsPanel.svelte';

const audio = makeTrackAudio({ id: 'audio-a', track_id: 'track-a', version_number: 1 });
const song = makeSunoSongVersion({
  id: 'song-a',
  generation_id: 'generation-a',
  position: 0,
  title: 'Generated song',
  status: 'complete',
  kept_audio_id: null,
});
function generation(overrides: Partial<SunoGeneration> = {}): SunoGeneration {
  const id = overrides.id ?? 'generation-a';
  return makeSunoGeneration({
    id,
    track_id: 'track-a',
    status: 'succeeded',
    error_code: null,
    detail: null,
    plan_version_id: null,
    lyrics_version_id: null,
    songs: [makeSunoSongVersion({ ...song, id: `${id}-song`, generation_id: id })],
    ...overrides,
  });
}

interface PanelOptions {
  generations?: SunoGeneration[];
  getGenerations?: () => Response | Promise<Response>;
  audioVersions?: ReturnType<typeof makeTrackAudio>[];
  flow?: SunoDownloadFlow;
  downloadDeps?: (client: QueryClient) => SunoDownloadDeps;
  onadded?: (item: ReturnType<typeof makeTrackAudio>) => void;
  dismissSong?: (songId: string) => Promise<unknown>;
  generationState?: 'ready' | 'loading' | 'off';
}

function mount(options: PanelOptions = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const generations = options.generations ?? [generation()];
  server.use(
    http.get(`${BASE}/v1/studio/tracks/track-a/suno-generations`, async () =>
      options.getGenerations
        ? await options.getGenerations()
        : HttpResponse.json(makeCursorPage(generations, 20, false)),
    ),
    http.get(`${BASE}/v1/studio/tracks/track-a/audio`, () =>
      HttpResponse.json(makeCursorPage(options.audioVersions ?? [audio], 30, false)),
    ),
  );
  const onadded = options.onadded ?? vi.fn();
  const downloadFlow = options.flow ?? new SunoDownloadFlow();
  const downloadDeps = options.downloadDeps
    ? () => options.downloadDeps!(client)
    : () => ({
        importSong: vi.fn(),
        keepSong: vi.fn().mockResolvedValue({ status: 201, result: makeSunoImportOut() }),
        setCurrent: vi.fn().mockResolvedValue(undefined),
        wait: vi.fn(),
      });
  const view = render(QueryHarness, {
    props: {
      component: SunoSongsPanel as Component<object>,
      componentProps: {
        projectId: 'project-a',
        trackId: 'track-a',
        track: makeTrackDetail({ id: 'track-a', library_project_id: 'project-a' }),
        generationState: options.generationState ?? 'ready',
        account: {
          data: makeSunoAccount(),
          error: null,
          isPending: false,
          isRefetchError: false,
          refetch: vi.fn(),
        },
        downloadFlow,
        downloadDeps,
        dismissSong: options.dismissSong ?? vi.fn().mockResolvedValue(undefined),
        ongenerate: vi.fn(),
        onadded,
      },
      client,
    },
  });
  return { ...view, client, onadded, downloadFlow };
}

async function clickKeep(card: HTMLElement) {
  await fireEvent.click(within(card).getByRole('button', { name: m.suno_song_keep() }));
  const choices = within(card).getAllByRole('button', { name: m.suno_song_keep() });
  await fireEvent.click(choices.at(-1)!);
}

function keptOutcome(
  status: 200 | 201,
  overrides: Partial<ReturnType<typeof makeSunoImportOut>> = {},
) {
  const result = makeSunoImportOut({ audio, ...overrides });
  return { status, result } as SunoDownloadOutcome['response'];
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.setPage?.({ url: new URL('http://localhost/app/studio/project-a/tracks/track-a') });
});
afterEach(() => cleanup());

describe('SunoSongsPanel', () => {
  it('a failed first request shows its error and Retry', async () => {
    let requests = 0;
    const { client } = mount({
      generations: [],
      getGenerations: () => {
        requests++;
        return requests === 1
          ? HttpResponse.json(
              { error: 'bad_request', message: 'failed', status_code: 400 },
              { status: 400 },
            )
          : HttpResponse.json(makeCursorPage([], 20, false));
      },
    });
    expect(await screen.findByRole('alert')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: m.common_retry() }));
    await waitFor(() => expect(requests).toBe(2));
    expect(screen.queryByRole('alert')).toBeNull();
    client.clear();
  });

  it('no panel while the first request is pending with no rows', async () => {
    let requested!: () => void;
    let release!: () => void;
    const requestStarted = new Promise<void>((resolve) => (requested = resolve));
    const pending = new Promise<void>((resolve) => (release = resolve));
    const { client } = mount({
      generations: [],
      getGenerations: async () => {
        requested();
        await pending;
        return HttpResponse.json(makeCursorPage([], 20, false));
      },
    });
    await requestStarted;
    expect(screen.queryByRole('heading', { name: m.suno_songs_title() })).toBeNull();
    release();
    client.clear();
  });

  it('the keep credit dialog renders in the panel, outside every card and hidden panel', async () => {
    const flow = new SunoDownloadFlow();
    flow.phase = 'needs_credit';
    flow.request = {
      kind: 'keep',
      trackTitle: 'Track A',
      song: { id: 'song-a', title: 'Generated song', imageUrl: null, durationMs: 180_000 },
      generationId: 'generation-a',
      timing: true,
      makeCurrent: false,
    };
    const { client } = mount({ flow });
    await screen.findByRole('heading', { name: m.suno_songs_title() });
    const dialogs = screen.getAllByRole('dialog', { name: m.suno_keep_credit_title() });
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0]?.closest('article')).toBeNull();
    expect(dialogs[0]?.closest('[hidden]')).toBeNull();
    client.clear();
  });

  it('keep 201 shows Kept and signals the new audio row for highlighting', async () => {
    const currentGeneration = generation();
    const onadded = vi.fn();
    const outcome = keptOutcome(201);
    const { client } = mount({
      generations: [currentGeneration],
      onadded,
      downloadDeps: (queryClient) => ({
        importSong: vi.fn(),
        keepSong: vi.fn().mockImplementation(async () => {
          const updated = {
            ...currentGeneration,
            songs: [{ ...currentGeneration.songs[0]!, kept_audio_id: audio.id }],
          };
          queryClient.setQueryData<InfiniteData<GenerationPage>>(
            studioKeys.sunoGenerations('track-a'),
            (old) =>
              old
                ? { ...old, pages: old.pages.map((page) => ({ ...page, items: [updated] })) }
                : { pages: [makeCursorPage([updated], 20, false)], pageParams: [null] },
          );
          return outcome;
        }),
        setCurrent: vi.fn().mockResolvedValue(undefined),
        wait: vi.fn(),
      }),
    });
    const card = (await screen.findByText('Generated song')).closest('article')!;
    await clickKeep(card);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: m.suno_song_kept({ number: '1' }) })).toBeTruthy(),
    );
    expect(onadded).toHaveBeenCalledWith(audio);
    expect(mocks.addToast).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'success',
        message: expect.stringContaining(m.suno_keep_added({ number: '1' })),
      }),
    );
    client.clear();
  });

  it('documents_missing adds its line to the keep result toast', async () => {
    const response = keptOutcome(201, { documents_missing: true });
    const { client } = mount({
      downloadDeps: () => ({
        importSong: vi.fn(),
        keepSong: vi.fn().mockResolvedValue(response),
        setCurrent: vi.fn().mockResolvedValue(undefined),
        wait: vi.fn(),
      }),
    });
    const card = (await screen.findByText('Generated song')).closest('article')!;
    await clickKeep(card);
    await waitFor(() =>
      expect(mocks.addToast).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining(m.suno_keep_documents_missing()),
        }),
      ),
    );
    client.clear();
  });

  it('suno_song_not_ready on a terminal song shows the text and leaves Keep enabled', async () => {
    const lateSong = makeSunoSongVersion({
      id: 'late-song',
      generation_id: 'generation-a',
      status: 'streaming',
    });
    const keepSong = vi.fn().mockRejectedValue(
      new ApiRequestError({
        error: 'suno_song_not_ready',
        message: 'The song is not ready yet',
        status_code: 409,
      }),
    );
    const terminal = generation({
      status: 'failed',
      error_code: 'suno_generation_timeout',
      songs: [lateSong],
    });
    const { client } = mount({
      generations: [terminal],
      downloadDeps: () => ({
        importSong: vi.fn(),
        keepSong,
        setCurrent: vi.fn().mockResolvedValue(undefined),
        wait: vi.fn(),
      }),
    });
    const card = (await screen.findByText(lateSong.title!)).closest('article')!;
    await clickKeep(card);
    expect(await screen.findByText(m.suno_error_song_not_ready())).toBeTruthy();
    expect(keepSong).toHaveBeenCalledOnce();
    expect(card.querySelector<HTMLButtonElement>('[data-song-keep-button]')?.disabled).toBe(false);
    client.clear();
  });

  it('200 says the song was already kept', async () => {
    const response = keptOutcome(200);
    const { client } = mount({
      downloadDeps: () => ({
        importSong: vi.fn(),
        keepSong: vi.fn().mockResolvedValue(response),
        setCurrent: vi.fn().mockResolvedValue(undefined),
        wait: vi.fn(),
      }),
    });
    const card = (await screen.findByText('Generated song')).closest('article')!;
    await clickKeep(card);
    await waitFor(() =>
      expect(mocks.addToast).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'info', message: m.suno_keep_already({ number: '1' }) }),
      ),
    );
    client.clear();
  });

  it('dismiss is disabled while the generation is active', async () => {
    const { client } = mount({
      generations: [generation({ status: 'submitted' })],
    });
    const card = (await screen.findByText('Generated song')).closest('article')!;
    expect(
      (within(card).getByRole('button', { name: m.suno_song_dismiss() }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    client.clear();
  });

  it('dismiss removes the song after confirming', async () => {
    const initial = generation();
    const dismissSong = vi.fn().mockImplementation(async () => {
      client.setQueryData<InfiniteData<GenerationPage>>(
        studioKeys.sunoGenerations('track-a'),
        (old) =>
          old
            ? {
                ...old,
                pages: old.pages.map((page) => ({
                  ...page,
                  items: page.items.map((item) => ({ ...item, songs: [] })),
                })),
              }
            : old,
      );
    });
    const { client } = mount({ generations: [initial], dismissSong });
    const card = (await screen.findByText('Generated song')).closest('article')!;
    await fireEvent.click(within(card).getByRole('button', { name: m.suno_song_dismiss() }));
    const dialog = await screen.findByRole('dialog', { name: m.suno_dismiss_title() });
    expect(dialog.textContent).toContain('Suno library');
    await fireEvent.click(within(dialog).getByRole('button', { name: m.suno_song_dismiss() }));
    await waitFor(() => expect(screen.queryByText('Generated song')).toBeNull());
    expect(dismissSong).toHaveBeenCalledWith('generation-a-song');
    client.clear();
  });

  it('late keep only toasts after the panel unmounts', async () => {
    let release!: (outcome: SunoDownloadOutcome) => void;
    const pending = new Promise<SunoDownloadOutcome>((resolve) => (release = resolve));
    const onadded = vi.fn();
    const view = mount({
      onadded,
      downloadDeps: () => ({
        importSong: vi.fn(),
        keepSong: () => pending.then((outcome) => outcome.response),
        setCurrent: vi.fn().mockResolvedValue(undefined),
        wait: vi.fn(),
      }),
    });
    const card = (await screen.findByText('Generated song')).closest('article')!;
    await fireEvent.click(within(card).getByRole('button', { name: m.suno_song_keep() }));
    const keepButton = within(card).getAllByRole('button', { name: m.suno_song_keep() }).at(-1)!;
    await fireEvent.click(keepButton);
    view.unmount();
    release({ response: keptOutcome(201), currentError: null });
    await waitFor(() => expect(mocks.addToast).toHaveBeenCalledOnce());
    expect(mocks.addToast.mock.calls[0]?.[0].message).toContain('First track');
    expect(onadded).not.toHaveBeenCalled();
    view.client.clear();
  });

  it('refetch error keeps cards and offers Retry', async () => {
    let fail = false;
    const { client } = mount({
      getGenerations: () =>
        fail
          ? HttpResponse.json(
              { error: 'bad_request', message: 'failed', status_code: 400 },
              { status: 400 },
            )
          : HttpResponse.json(makeCursorPage([generation()], 20, false)),
    });
    await screen.findByText('Generated song');
    fail = true;
    await client.refetchQueries({ queryKey: studioKeys.sunoGenerations('track-a') });
    expect(screen.getByText('Generated song')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain(m.studio_refresh_error());
    fail = false;
    await fireEvent.click(screen.getByRole('button', { name: m.common_retry() }));
    await waitFor(() => expect(screen.getByText('Generated song')).toBeTruthy());
    client.clear();
  });

  it('Try again after a remount still toasts and highlights the audio row', async () => {
    const flow = new SunoDownloadFlow();
    const audioResult = makeSunoImportOut({ audio });
    const firstDeps: SunoDownloadDeps = {
      importSong: vi.fn(),
      keepSong: vi.fn().mockRejectedValue(new TypeError('network error')),
      setCurrent: vi.fn().mockResolvedValue(undefined),
      wait: vi.fn(),
    };
    const first = mount({ flow, downloadDeps: () => firstDeps });
    const card = (await screen.findByText('Generated song')).closest('article')!;
    await clickKeep(card);
    await screen.findByRole('button', { name: m.suno_generate_try_again() });
    first.unmount();

    const onadded = vi.fn();
    const retryDeps: SunoDownloadDeps = {
      importSong: vi.fn(),
      keepSong: vi.fn().mockResolvedValue({ status: 201, result: audioResult }),
      setCurrent: vi.fn().mockResolvedValue(undefined),
      wait: vi.fn(),
    };
    const second = mount({ flow, onadded, downloadDeps: () => retryDeps });
    await fireEvent.click(await screen.findByRole('button', { name: m.suno_generate_try_again() }));
    await waitFor(() => expect(onadded).toHaveBeenCalledWith(audio));
    expect(mocks.addToast).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'success', message: m.suno_keep_added({ number: '1' }) }),
    );
    second.client.clear();
    first.client.clear();
  });
});
