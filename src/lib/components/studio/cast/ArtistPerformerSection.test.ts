import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import { makeArtist, makeCastMemberSummary } from '../../../../mocks/factories/studio';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import * as m from '$paraglide/messages';
import ArtistPerformerSection from './ArtistPerformerSection.svelte';

afterEach(() => {
  cleanup();
  server.resetHandlers();
});

function mount(artist = makeArtist({ id: 'artist-cast-test', performer_cast_member_id: null })) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const view = render(QueryHarness, {
    props: {
      component: ArtistPerformerSection as Component<object>,
      componentProps: { artist },
      client,
    },
  });
  return { ...view, client };
}

describe('ArtistPerformerSection', () => {
  it('patches only the selected performer id', async () => {
    const member = makeCastMemberSummary({ id: 'cast-picker-member', name: 'Mira' });
    let body: unknown;
    server.use(
      http.get(`${BASE}/v1/studio/cast`, () =>
        HttpResponse.json({ items: [member], limit: 30, has_more: false, next_cursor: null }),
      ),
      http.patch(`${BASE}/v1/studio/artists/artist-cast-test`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(
          makeArtist({ id: 'artist-cast-test', performer_cast_member_id: member.id }),
        );
      }),
    );
    const { client } = mount();
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_choose_member() }));
    await fireEvent.click(
      await screen.findByRole('button', { name: m.studio_cast_use_as_performer() }),
    );
    await waitFor(() => expect(body).toEqual({ performer_cast_member_id: member.id }));
    client.clear();
  });

  it('offers unlink when the linked member no longer exists', async () => {
    const artist = makeArtist({
      id: 'artist-cast-missing',
      performer_cast_member_id: 'missing-cast',
    });
    let body: unknown;
    server.use(
      http.get(`${BASE}/v1/studio/cast/missing-cast`, () =>
        HttpResponse.json(
          { error: 'cast_member_not_found', message: 'missing', status_code: 404 },
          { status: 404 },
        ),
      ),
      http.patch(`${BASE}/v1/studio/artists/artist-cast-missing`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...artist, performer_cast_member_id: null });
      }),
    );
    const { client } = mount(artist);
    await screen.findByText(m.studio_cast_performer_member_missing());
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_unlink() }));
    await waitFor(() => expect(body).toEqual({ performer_cast_member_id: null }));
    client.clear();
  });
});
