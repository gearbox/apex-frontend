import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { get } from 'svelte/store';
import { QueryClient } from '@tanstack/svelte-query';
import type { Component } from 'svelte';
import type { BeforeNavigate } from '@sveltejs/kit';
import { http, HttpResponse } from 'msw';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { makeTrackAudio, makeTrackDetail } from '../../../../mocks/factories/studio';
import { appIsDirty } from '$lib/services/appDirty';
import { clearToasts, toasts } from '$lib/stores/toasts';
import { studioKeys } from '$lib/queries/studio';
import type { TrackRelease } from '$lib/queries/studioReleases';

const navigationMock = vi.hoisted(() => ({ beforeNavigate: vi.fn(), goto: vi.fn() }));
vi.mock('$app/navigation', () => navigationMock);

import ReleaseSheet from './ReleaseSheet.svelte';

function navigate(overrides: Partial<BeforeNavigate> & Pick<BeforeNavigate, 'type'>) {
  const target = {
    url: new URL('https://example.test/previous'),
    params: null,
    route: { id: null },
    scroll: null,
  };
  const navigation = {
    from: target,
    to: target,
    willUnload: false,
    complete: Promise.resolve(),
    cancel: vi.fn(),
    ...overrides,
  } as unknown as BeforeNavigate;
  const guard = navigationMock.beforeNavigate.mock.calls.at(-1)?.[0] as
    ((navigation: BeforeNavigate) => void) | undefined;
  guard?.(navigation);
  return navigation;
}

function makeRelease(overrides: Partial<TrackRelease> = {}): TrackRelease {
  const now = '2026-06-14T12:00:00Z';
  return {
    id: 'release-a',
    track_id: 'track-a',
    destination: 'soundcloud',
    label: null,
    url: 'https://soundcloud.com/artist/song',
    released_on: '2026-06-01',
    audio: { id: 'audio-current', version_number: 3, label: 'Master' },
    external_id: null,
    note: null,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function renderSheet(
  release: TrackRelease | null = null,
  audioVersions?: ReturnType<typeof makeTrackAudio>[],
) {
  const onclose = vi.fn();
  const currentAudio = makeTrackAudio({
    id: 'audio-current',
    track_id: 'track-a',
    version_number: 3,
    label: 'Master',
    is_current: true,
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(QueryHarness, {
    props: {
      component: ReleaseSheet as Component<object>,
      componentProps: {
        trackId: 'track-a',
        track: makeTrackDetail({
          id: 'track-a',
          current_audio: currentAudio,
          current_audio_version_id: currentAudio.id,
        }),
        audioVersions: audioVersions ?? [currentAudio],
        release,
        onclose,
      },
      client,
    },
  });
  return { ...view, client, onclose };
}

afterEach(() => {
  expect(get(appIsDirty)).toBe(false);
  navigationMock.beforeNavigate.mockReset();
  navigationMock.goto.mockReset();
});

describe('ReleaseSheet', () => {
  it('fields are labelled and add defaults to the current audio version', async () => {
    const { client, unmount } = renderSheet();
    expect(screen.getByLabelText('Destination')).toBeTruthy();
    expect(screen.getByLabelText('Link')).toBeTruthy();
    expect(screen.getByLabelText('Label')).toBeTruthy();
    expect(screen.getByLabelText('Release date')).toBeTruthy();
    expect(screen.getByLabelText('Audio version')).toBeTruthy();
    expect(screen.getByLabelText('Note')).toBeTruthy();
    expect((screen.getByLabelText('Audio version') as HTMLSelectElement).value).toBe(
      'audio-current',
    );
    unmount();
    client.clear();
  });

  it('posts the save-time form snapshot with the contract body', async () => {
    let requestBody: unknown;
    const saved = makeRelease({ id: 'release-created' });
    server.use(
      http.post(`${BASE}/v1/studio/tracks/track-a/releases`, async ({ request }) => {
        requestBody = await request.json();
        return HttpResponse.json(saved, { status: 201 });
      }),
    );
    const { client, onclose, unmount } = renderSheet();
    await fireEvent.input(screen.getByLabelText('Link'), {
      target: { value: 'https://soundcloud.com/artist/song' },
    });
    await fireEvent.input(screen.getByLabelText('Label'), { target: { value: '  Radio edit  ' } });
    await fireEvent.input(screen.getByLabelText('Release date'), {
      target: { value: '2026-06-14' },
    });
    await fireEvent.input(screen.getByLabelText('Note'), { target: { value: '  First single  ' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(requestBody).toEqual({
      destination: 'soundcloud',
      label: 'Radio edit',
      url: 'https://soundcloud.com/artist/song',
      released_on: '2026-06-14',
      audio_version_id: 'audio-current',
      note: 'First single',
    });
    unmount();
    client.clear();
  });

  it('switching to Offline hides and clears the URL and requires a label', async () => {
    let requestBody: unknown;
    server.use(
      http.post(`${BASE}/v1/studio/tracks/track-a/releases`, async ({ request }) => {
        requestBody = await request.json();
        return HttpResponse.json(makeRelease({ destination: 'offline', url: null }), {
          status: 201,
        });
      }),
    );
    const { client, unmount } = renderSheet();
    await fireEvent.input(screen.getByLabelText('Link'), {
      target: { value: 'https://soundcloud.com/artist/song' },
    });
    await fireEvent.change(screen.getByLabelText('Destination'), { target: { value: 'offline' } });
    expect(screen.queryByLabelText('Link')).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter a label for this destination.')).toBeTruthy();
    expect(requestBody).toBeUndefined();

    await fireEvent.input(screen.getByLabelText('Label'), { target: { value: 'Local archive' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(requestBody).toEqual({
        destination: 'offline',
        label: 'Local archive',
        url: null,
        released_on: null,
        audio_version_id: 'audio-current',
        note: null,
      }),
    );
    unmount();
    client.clear();
  });

  it('edit sends only changed fields, including null date and URL clears', async () => {
    const calls: unknown[] = [];
    server.use(
      http.patch(`${BASE}/v1/studio/releases/release-a`, async ({ request }) => {
        const body = await request.json();
        calls.push(body);
        return HttpResponse.json(
          makeRelease({
            destination: 'offline',
            label: 'Local archive',
            url: null,
            released_on: null,
          }),
        );
      }),
    );
    let rendered = renderSheet(makeRelease());
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    await fireEvent.input(screen.getByLabelText('Release date'), { target: { value: '' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls).toEqual([{ released_on: null }]));
    rendered.unmount();
    rendered.client.clear();

    rendered = renderSheet(makeRelease());
    await fireEvent.change(screen.getByLabelText('Destination'), { target: { value: 'offline' } });
    await fireEvent.input(screen.getByLabelText('Label'), { target: { value: 'Local archive' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(calls[1]).toEqual({
        destination: 'offline',
        label: 'Local archive',
        url: null,
      }),
    );
    rendered.unmount();
    rendered.client.clear();
  });

  it('maps duplicate server links to the URL field', async () => {
    server.use(
      http.post(`${BASE}/v1/studio/tracks/track-a/releases`, () =>
        HttpResponse.json(
          {
            error: 'release_already_exists',
            message: 'duplicate',
            status_code: 409,
          },
          { status: 409 },
        ),
      ),
    );
    const { client, unmount } = renderSheet();
    await fireEvent.input(screen.getByLabelText('Link'), {
      target: { value: 'https://soundcloud.com/artist/song' },
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const issue = await screen.findByText('This link is already recorded for this destination.');
    expect(issue.getAttribute('role')).toBe('alert');
    expect(screen.getByLabelText('Link').getAttribute('aria-describedby')).toContain('url-error');
    unmount();
    client.clear();
  });

  it('release_not_found while editing closes the sheet and refreshes the list', async () => {
    server.use(
      http.patch(`${BASE}/v1/studio/releases/release-a`, () =>
        HttpResponse.json(
          { error: 'release_not_found', message: 'missing', status_code: 404 },
          { status: 404 },
        ),
      ),
    );
    const { client, onclose, unmount } = renderSheet(makeRelease());
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await fireEvent.input(screen.getByLabelText('Release date'), {
      target: { value: '2026-06-14' },
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(
      invalidate.mock.calls.some(([filters]) => filters?.queryKey?.at(-1) === 'releases'),
    ).toBe(true);
    unmount();
    client.clear();
  });

  it('submits the values from the moment of saving', async () => {
    let requestBody: unknown;
    let releaseRequest!: () => void;
    let requestStarted!: () => void;
    const gate = new Promise<void>((resolve) => (releaseRequest = resolve));
    const started = new Promise<void>((resolve) => (requestStarted = resolve));
    server.use(
      http.post(`${BASE}/v1/studio/tracks/track-a/releases`, async ({ request }) => {
        requestBody = await request.json();
        requestStarted();
        await gate;
        return HttpResponse.json(makeRelease({ id: 'release-created' }), { status: 201 });
      }),
    );
    const { client, onclose, unmount } = renderSheet();
    await fireEvent.input(screen.getByLabelText('Link'), {
      target: { value: 'https://soundcloud.com/artist/submitted' },
    });
    const saving = fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await started;
    await fireEvent.input(screen.getByLabelText('Link'), {
      target: { value: 'https://soundcloud.com/artist/typed-later' },
    });
    releaseRequest();
    await saving;
    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(requestBody).toMatchObject({ url: 'https://soundcloud.com/artist/submitted' });
    unmount();
    client.clear();
  });

  it('asks before discarding, tracks app dirtiness, and clears it when closed', async () => {
    const { client, onclose, unmount } = renderSheet();
    await fireEvent.input(screen.getByLabelText('Label'), { target: { value: 'Draft' } });
    await waitFor(() => expect(get(appIsDirty)).toBe(true));
    await fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[0]!);
    expect(await screen.findByRole('heading', { name: 'Discard changes?' })).toBeTruthy();
    expect(onclose).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(onclose).toHaveBeenCalledOnce();
    unmount();
    await waitFor(() => expect(get(appIsDirty)).toBe(false));
    client.clear();
  });

  it('Back with unsaved changes asks before leaving', async () => {
    const historyGo = vi.spyOn(history, 'go').mockImplementation(() => {});
    const { client, onclose, unmount } = renderSheet();
    const date = screen.getByLabelText('Release date') as HTMLInputElement;
    await fireEvent.input(date, { target: { value: '2026-06-10' } });

    const firstBack = navigate({ type: 'popstate', delta: -1 });
    expect(firstBack.cancel).toHaveBeenCalledOnce();
    const firstDialog = await screen.findByRole('dialog', { name: 'Discard changes?' });
    await fireEvent.click(within(firstDialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Discard changes?' })).toBeNull();
    expect(date.value).toBe('2026-06-10');
    expect(onclose).not.toHaveBeenCalled();

    const secondBack = navigate({ type: 'popstate', delta: -1 });
    expect(secondBack.cancel).toHaveBeenCalledOnce();
    const discardDialog = await screen.findByRole('dialog', { name: 'Discard changes?' });
    await fireEvent.click(within(discardDialog).getByRole('button', { name: 'Discard changes' }));
    expect(historyGo).toHaveBeenCalledWith(-1);
    expect(onclose).not.toHaveBeenCalled();

    unmount();
    await waitFor(() => expect(get(appIsDirty)).toBe(false));
    historyGo.mockRestore();
    client.clear();
  });

  it('reload with unsaved changes uses the browser prompt', async () => {
    const { client, unmount } = renderSheet();
    const cleanBack = navigate({ type: 'popstate', delta: -1 });
    expect(cleanBack.cancel).not.toHaveBeenCalled();

    await fireEvent.input(screen.getByLabelText('Label'), { target: { value: 'Draft' } });
    const reload = navigate({ type: 'leave', to: null, willUnload: true });
    expect(reload.cancel).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog', { name: 'Discard changes?' })).toBeNull();

    unmount();
    client.clear();
  });

  it('late result after leaving the track', async () => {
    let finishRequest!: () => void;
    let requestStarted!: () => void;
    const gate = new Promise<void>((resolve) => (finishRequest = resolve));
    const started = new Promise<void>((resolve) => (requestStarted = resolve));
    const saved = makeRelease({ id: 'release-late' });
    server.use(
      http.post(`${BASE}/v1/studio/tracks/track-a/releases`, async () => {
        requestStarted();
        await gate;
        return HttpResponse.json(saved, { status: 201 });
      }),
    );
    const previousToasts = get(toasts);
    const { client, onclose, unmount } = renderSheet();
    await fireEvent.input(screen.getByLabelText('Link'), {
      target: { value: 'https://soundcloud.com/artist/late-result' },
    });
    const saving = fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await started;
    unmount();
    finishRequest();
    await saving;

    await waitFor(() => {
      expect(
        client.getQueryData<{ items: TrackRelease[] }>(studioKeys.releases('track-a'))?.items,
      ).toContainEqual(saved);
    });
    expect(get(toasts)).toEqual(previousToasts);
    expect(onclose).not.toHaveBeenCalled();
    client.clear();
  });

  it('keeps the linked version selectable before audio loads', async () => {
    let patchBody: unknown;
    server.use(
      http.patch(`${BASE}/v1/studio/releases/release-a`, async ({ request }) => {
        patchBody = await request.json();
        return HttpResponse.json(makeRelease({ audio: null }));
      }),
    );
    const release = makeRelease({
      audio: { id: 'audio-old', version_number: 1, label: 'Earlier take' },
    });
    const { client, unmount } = renderSheet(release, []);
    const audio = screen.getByLabelText('Audio version') as HTMLSelectElement;
    expect(audio.value).toBe('audio-old');
    await fireEvent.change(audio, { target: { value: '' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patchBody).toEqual({ audio_version_id: null }));
    unmount();
    client.clear();
  });

  it('create on a deleted track says the track is gone', async () => {
    clearToasts();
    server.use(
      http.post(`${BASE}/v1/studio/tracks/track-a/releases`, () =>
        HttpResponse.json(
          { error: 'not_found', message: 'missing track', status_code: 404 },
          { status: 404 },
        ),
      ),
    );
    const { client, onclose, unmount } = renderSheet();
    await fireEvent.input(screen.getByLabelText('Link'), {
      target: { value: 'https://soundcloud.com/artist/gone-track' },
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(get(toasts).at(-1)?.message).toBe("This track isn't here any more.");
    unmount();
    client.clear();
    clearToasts();
  });
});
