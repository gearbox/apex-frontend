import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { get } from 'svelte/store';
import { QueryClient } from '@tanstack/svelte-query';
import type { Component } from 'svelte';
import { http, HttpResponse } from 'msw';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { makeTrackAudio, makeTrackDetail } from '../../../../mocks/factories/studio';
import { appIsDirty } from '$lib/services/appDirty';
import type { TrackRelease } from '$lib/queries/studioReleases';
import ReleaseSheet from './ReleaseSheet.svelte';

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

function renderSheet(release: TrackRelease | null = null) {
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
        audioVersions: [currentAudio],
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
});
