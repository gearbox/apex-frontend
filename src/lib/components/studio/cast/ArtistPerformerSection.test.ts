import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import {
  makeArtist,
  makeCastMember,
  makeCastMemberSummary,
} from '../../../../mocks/factories/studio';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import * as m from '$paraglide/messages';
import { setLocale } from '$paraglide/runtime';
import ArtistPerformerSection from './ArtistPerformerSection.svelte';

afterEach(() => {
  setLocale('en', { reload: false });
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
      await screen.findByRole('button', {
        name: m.studio_cast_use_member_as_performer({ name: 'Mira' }),
      }),
    );
    await waitFor(() => expect(body).toEqual({ performer_cast_member_id: member.id }));
    client.clear();
  });

  it('shows a failed choice inside the picker', async () => {
    const member = makeCastMemberSummary({ id: 'cast-gone', name: 'Gone' });
    server.use(
      http.get(`${BASE}/v1/studio/cast`, () =>
        HttpResponse.json({ items: [member], limit: 30, has_more: false, next_cursor: null }),
      ),
      http.patch(`${BASE}/v1/studio/artists/artist-picker-probe`, () =>
        HttpResponse.json(
          { error: 'cast_member_not_found', message: 'gone', status_code: 404 },
          { status: 404 },
        ),
      ),
    );
    mount(makeArtist({ id: 'artist-picker-probe', performer_cast_member_id: null }));
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_choose_member() }));
    await fireEvent.click(
      await screen.findByRole('button', {
        name: m.studio_cast_use_member_as_performer({ name: 'Gone' }),
      }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByRole('alert')).toBeTruthy();
    const section = screen.getByRole('region', { name: m.studio_cast_performer_section_title() });
    expect(within(section).queryByRole('alert')).toBeNull();
  });

  it('refreshes the list when the chosen member is gone', async () => {
    const member = makeCastMemberSummary({ id: 'cast-disappeared', name: 'Gone' });
    let memberDeleted = false;
    let refreshAfterDelete = 0;
    server.use(
      http.get(`${BASE}/v1/studio/cast`, () => {
        if (memberDeleted) refreshAfterDelete += 1;
        return HttpResponse.json({
          items: memberDeleted ? [] : [member],
          limit: 30,
          has_more: false,
          next_cursor: null,
        });
      }),
      http.patch(`${BASE}/v1/studio/artists/artist-gone-probe`, () => {
        memberDeleted = true;
        return HttpResponse.json(
          { error: 'cast_member_not_found', message: 'gone', status_code: 404 },
          { status: 404 },
        );
      }),
    );
    mount(makeArtist({ id: 'artist-gone-probe', performer_cast_member_id: null }));
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_choose_member() }));
    const dialog = await screen.findByRole('dialog');
    await fireEvent.click(
      await within(dialog).findByRole('button', {
        name: m.studio_cast_use_member_as_performer({ name: 'Gone' }),
      }),
    );
    await within(dialog).findByRole('alert');
    await waitFor(() => expect(refreshAfterDelete).toBeGreaterThan(0));
    await within(dialog).findByText(m.studio_cast_no_members());
    expect(
      within(dialog).queryByRole('button', {
        name: m.studio_cast_use_member_as_performer({ name: 'Gone' }),
      }),
    ).toBeNull();
    expect(within(dialog).getByText(m.studio_cast_no_members())).toBeTruthy();
  });

  it('closing the picker clears its error', async () => {
    const member = makeCastMemberSummary({ id: 'cast-picker-reopen', name: 'Mira' });
    server.use(
      http.get(`${BASE}/v1/studio/cast`, () =>
        HttpResponse.json({ items: [member], limit: 30, has_more: false, next_cursor: null }),
      ),
      http.patch(`${BASE}/v1/studio/artists/artist-picker-reopen`, () =>
        HttpResponse.json(
          { error: 'temporarily_unavailable', message: 'offline', status_code: 503 },
          { status: 503 },
        ),
      ),
    );
    mount(makeArtist({ id: 'artist-picker-reopen', performer_cast_member_id: null }));
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_choose_member() }));
    let dialog = await screen.findByRole('dialog');
    await fireEvent.click(
      await within(dialog).findByRole('button', {
        name: m.studio_cast_use_member_as_performer({ name: 'Mira' }),
      }),
    );
    await within(dialog).findByRole('alert');
    const cancelButtons = within(dialog).getAllByRole('button', { name: m.common_cancel() });
    await fireEvent.click(cancelButtons[0]!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_choose_member() }));
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('alert')).toBeNull();
  });

  it('unlink patches null', async () => {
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

  for (const locale of ['en', 'ru', 'sr'] as const) {
    it(`picker button names contain their visible text (${locale})`, async () => {
      setLocale(locale, { reload: false });
      const currentMember = makeCastMember({ id: 'cast-p4-a', name: 'Ada' });
      server.use(
        http.get(`${BASE}/v1/studio/cast`, () =>
          HttpResponse.json({
            items: [
              makeCastMemberSummary({ id: currentMember.id, name: currentMember.name }),
              makeCastMemberSummary({ id: 'cast-p4-b', name: 'Bo' }),
            ],
            limit: 30,
            has_more: false,
            next_cursor: null,
          }),
        ),
        http.get(`${BASE}/v1/studio/cast/${currentMember.id}`, () =>
          HttpResponse.json(currentMember),
        ),
      );
      mount(
        makeArtist({
          id: `artist-picker-names-${locale}`,
          performer_cast_member_id: currentMember.id,
        }),
      );
      await fireEvent.click(await screen.findByRole('button', { name: m.studio_cast_change() }));

      const current = await screen.findByRole('button', {
        name: m.studio_cast_current_performer_named({ name: 'Ada' }),
      });
      const selectable = screen.getByRole('button', {
        name: m.studio_cast_use_member_as_performer({ name: 'Bo' }),
      });
      for (const button of [current, selectable]) {
        const visible = (button.textContent ?? '').trim().toLowerCase();
        const accessibleName = (button.getAttribute('aria-label') ?? '').toLowerCase();
        expect(accessibleName.startsWith(visible)).toBe(true);
      }
    });
  }
});
