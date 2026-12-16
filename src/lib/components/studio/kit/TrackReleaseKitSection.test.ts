import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { Component } from 'svelte';
import { http, HttpResponse } from 'msw';
import type { components } from '$lib/api/types';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { makeTrack, makeTrackDetail } from '../../../../mocks/factories/studio';
import TrackReleaseKitSectionTestHost from './TrackReleaseKitSectionTestHost.svelte';

type Artwork = components['schemas']['ArtworkOut'];

function artwork(source: Artwork['source']): Artwork {
  return {
    source,
    distribution_ready: false,
    asset: {
      media_type: 'image',
      original: {
        url: `/v1/content/uploads/${source}-art`,
        width: 1000,
        height: 1000,
        content_type: 'image/jpeg',
        size_bytes: 1000,
      },
      variants: [],
      asset_ref: `upload:${source}-art`,
    },
  };
}

function renderTrackHost() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(QueryHarness, {
    props: {
      component: TrackReleaseKitSectionTestHost as Component<object>,
      componentProps: {},
      client,
    },
  });
  return { ...view, client };
}

afterEach(cleanup);

describe('TrackReleaseKitSection', () => {
  it('switching tracks resets the open sheets', async () => {
    server.use(
      http.get(`${BASE}/v1/studio/tracks/:id`, ({ params }) => {
        const id = String(params.id);
        return HttpResponse.json(
          makeTrackDetail({
            id,
            library_project_id: 'p',
            title: id === 't2' ? 'Second track' : 'First track',
            caption: id === 't2' ? 'Second caption' : 'First caption',
          }),
        );
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(QueryHarness, {
      props: {
        component: TrackReleaseKitSectionTestHost as Component<object>,
        componentProps: {},
        client,
      },
    });

    await screen.findByRole('button', { name: 'Edit texts' });
    await fireEvent.click(screen.getByRole('button', { name: 'Edit texts' }));
    expect(await screen.findByRole('dialog', { name: 'Edit release texts' })).toBeTruthy();
    await fireEvent.input(await screen.findByLabelText('Caption'), {
      target: { value: 'Unsaved first draft' },
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Switch track' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Edit release texts' })).toBeNull(),
    );
    expect(await screen.findByText('Second caption')).toBeTruthy();
    client.clear();
  });

  it("Remove renders the response's album fallback", async () => {
    server.use(
      http.get(`${BASE}/v1/studio/tracks/:id`, () =>
        HttpResponse.json(
          makeTrackDetail({
            id: 't1',
            library_project_id: 'p',
            artwork: artwork('track'),
          }),
        ),
      ),
      http.delete(`${BASE}/v1/studio/tracks/t1/artwork`, () =>
        HttpResponse.json(
          makeTrack({
            id: 't1',
            library_project_id: 'p',
            artwork: artwork('project'),
          }),
        ),
      ),
    );
    const { client } = renderTrackHost();
    await fireEvent.click(await screen.findByRole('button', { name: 'Remove track art' }));

    expect(await screen.findByText('Album art')).toBeTruthy();
    client.clear();
  });

  it('Remove is disabled while pending', async () => {
    let release!: () => void;
    let started!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const requestStarted = new Promise<void>((resolve) => (started = resolve));
    server.use(
      http.get(`${BASE}/v1/studio/tracks/:id`, () =>
        HttpResponse.json(
          makeTrackDetail({
            id: 't1',
            library_project_id: 'p',
            artwork: artwork('track'),
          }),
        ),
      ),
      http.delete(`${BASE}/v1/studio/tracks/t1/artwork`, async () => {
        started();
        await gate;
        return HttpResponse.json(makeTrack({ id: 't1', library_project_id: 'p' }));
      }),
    );
    const { client } = renderTrackHost();
    const remove = await screen.findByRole('button', { name: 'Remove track art' });
    await fireEvent.click(remove);
    await requestStarted;
    await waitFor(() => expect((remove as HTMLButtonElement).disabled).toBe(true));
    release();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Remove track art' })).toBeNull(),
    );
    client.clear();
  });
});
