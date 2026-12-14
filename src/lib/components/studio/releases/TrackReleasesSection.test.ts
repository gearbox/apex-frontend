import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { Component } from 'svelte';
import { http, HttpResponse } from 'msw';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { makeTrackDetail } from '../../../../mocks/factories/studio';
import type { TrackRelease } from '$lib/queries/studioReleases';
import TrackReleasesSection from './TrackReleasesSection.svelte';

function release(id: string, overrides: Partial<TrackRelease> = {}): TrackRelease {
  const now = '2026-06-14T12:00:00Z';
  return {
    id,
    track_id: 'track-a',
    destination: 'soundcloud',
    label: null,
    url: `https://soundcloud.com/artist/${id}`,
    released_on: null,
    audio: null,
    external_id: null,
    note: null,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function renderSection(items: TrackRelease[]) {
  server.use(
    http.get(`${BASE}/v1/studio/tracks/track-a/releases`, () => HttpResponse.json({ items })),
    http.get(`${BASE}/v1/studio/tracks/track-a/audio`, () =>
      HttpResponse.json({ items: [], limit: 30, has_more: false, next_cursor: null }),
    ),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(QueryHarness, {
    props: {
      component: TrackReleasesSection as Component<object>,
      componentProps: {
        trackId: 'track-a',
        track: makeTrackDetail({ id: 'track-a' }),
      },
      client,
    },
  });
  return { ...view, client };
}

describe('TrackReleasesSection', () => {
  it('lists releases in server order with host-only links and the linked audio chip', async () => {
    const dated = release('dated', {
      label: 'Radio edit',
      url: 'https://soundcloud.com:443/artist/dated?ref=campaign',
      released_on: '2026-06-14',
      audio: { id: 'audio-a', version_number: 3, label: 'Master' },
      note: 'A release note that is kept short.',
    });
    const undated = release('undated', {
      destination: 'offline',
      label: 'Local archive',
      url: null,
      audio: null,
    });
    const { client, unmount } = renderSection([dated, undated]);

    const rows = await screen.findAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText('SoundCloud')).toBeTruthy();
    expect(within(rows[1]!).getByText('Offline')).toBeTruthy();
    const link = within(rows[0]!).getByRole('link', { name: 'Open on soundcloud.com' });
    expect(link.textContent).toBe('soundcloud.com');
    expect(link.getAttribute('href')).toBe(dated.url);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.getAttribute('title')).toBe(dated.url);
    expect(within(rows[0]!).getByText('v3')).toBeTruthy();
    expect(within(rows[0]!).getByText('· Master')).toBeTruthy();
    expect(within(rows[1]!).getByText('No date')).toBeTruthy();
    unmount();
    client.clear();
  });

  it('shows the empty state when no releases exist', async () => {
    const { client, unmount } = renderSection([]);
    expect(await screen.findByText('Not released yet.')).toBeTruthy();
    unmount();
    client.clear();
  });

  it('disables Add at 50 releases and shows the limit hint', async () => {
    const items = Array.from({ length: 50 }, (_, index) =>
      release(`release-${index}`, {
        destination: index % 2 === 0 ? 'offline' : 'soundcloud',
        label: index % 2 === 0 ? `Archive ${index}` : null,
        url: index % 2 === 0 ? null : `https://soundcloud.com/song/${index}`,
      }),
    );
    const { client, unmount } = renderSection(items);
    await screen.findAllByRole('listitem');
    const add = await screen.findByRole('button', { name: 'Add release' });
    expect((add as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText('A track can have up to 50 releases.').length).toBeGreaterThan(0);
    unmount();
    client.clear();
  });

  it('switching releases resets the sheet to the selected release', async () => {
    const first = release('release-first', { label: 'First label' });
    const second = release('release-second', { label: 'Second label' });
    const { client, unmount } = renderSection([first, second]);
    const actions = await screen.findAllByRole('button', {
      name: 'Actions for SoundCloud release',
    });
    await fireEvent.click(actions[0]!);
    await fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    expect((screen.getByLabelText('Label') as HTMLInputElement).value).toBe('First label');
    await fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[0]!);

    const nextActions = await screen.findAllByRole('button', {
      name: 'Actions for SoundCloud release',
    });
    await fireEvent.click(nextActions[1]!);
    await fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    await waitFor(() =>
      expect((screen.getByLabelText('Label') as HTMLInputElement).value).toBe('Second label'),
    );
    unmount();
    client.clear();
  });

  it('refetch error keeps loaded releases visible', async () => {
    const item = release('kept');
    const { client, unmount } = renderSection([item]);
    await screen.findByText('SoundCloud');
    server.use(
      http.get(`${BASE}/v1/studio/tracks/track-a/releases`, () =>
        HttpResponse.json(
          { error: 'server_error', message: 'failed', status_code: 500 },
          { status: 500 },
        ),
      ),
    );
    await client.invalidateQueries({ queryKey: ['studio', 'track', 'track-a', 'releases'] });
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(screen.getByText('SoundCloud')).toBeTruthy();
    unmount();
    client.clear();
  });
});
