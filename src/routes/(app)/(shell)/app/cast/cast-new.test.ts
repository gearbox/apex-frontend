import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import { server } from '../../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../../mocks/config';
import { makeArtist, makeCastMember } from '../../../../../mocks/factories/studio';
import QueryHarness from '../../../../../tests/QueryHarness.svelte';
import type { Component } from 'svelte';
import * as m from '$paraglide/messages';

const state = vi.hoisted(() => ({
  url: new URL('http://localhost/app/cast/new'),
  listeners: [] as Array<(value: { url: URL }) => void>,
  setUrl(url: URL) {
    this.url = url;
    for (const listener of this.listeners) listener({ url });
  },
}));
vi.mock('$app/stores', () => ({
  page: {
    subscribe: (run: (value: { url: URL }) => void) => {
      state.listeners.push(run);
      run({ url: state.url });
      return () => {
        state.listeners = state.listeners.filter((listener) => listener !== run);
      };
    },
  },
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn().mockResolvedValue(undefined) }));
import { goto } from '$app/navigation';
import Page from './new/+page.svelte';

afterEach(() => {
  cleanup();
  server.resetHandlers();
});
beforeEach(() => {
  state.setUrl(new URL('http://localhost/app/cast/new'));
  vi.clearAllMocks();
});

function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(QueryHarness, {
    props: { component: Page as Component<object>, componentProps: {}, client },
  });
  return client;
}

describe('cast create route', () => {
  it('posts only normalized member fields and navigates to the created member', async () => {
    let body: unknown;
    const member = makeCastMember({
      id: '00000000-0000-4000-8000-000000000081',
      name: 'Iris Vale',
    });
    server.use(
      http.post(`${BASE}/v1/studio/cast`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(member, { status: 201 });
      }),
    );
    mount();
    await fireEvent.input(screen.getByLabelText(m.studio_cast_name_label()), {
      target: { value: '  Iris   Vale ' },
    });
    await fireEvent.input(screen.getByLabelText(m.studio_cast_appearance_label()), {
      target: { value: '  tall   woman ' },
    });
    await fireEvent.input(screen.getByLabelText(m.studio_cast_description_label()), {
      target: { value: '  Silver hair  ' },
    });
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_new_member() }));
    await waitFor(() =>
      expect(body).toEqual({
        name: 'Iris Vale',
        appearance: 'tall woman',
        description: 'Silver hair',
      }),
    );
    await waitFor(() =>
      expect(goto).toHaveBeenCalledWith('/app/cast/00000000-0000-4000-8000-000000000081'),
    );
  });

  it('prefills from the artist without replacing typed text, then creates and links', async () => {
    const artistId = '00000000-0000-4000-8000-000000000082';
    const artist = makeArtist({ id: artistId, name: 'Mira Vale' });
    const member = makeCastMember({
      id: '00000000-0000-4000-8000-000000000083',
      name: 'My version',
    });
    state.setUrl(new URL(`http://localhost/app/cast/new?performer_for=${artistId}`));
    let finishArtist!: () => void;
    const artistReady = new Promise<void>((resolve) => {
      finishArtist = resolve;
    });
    let createBody: unknown;
    let linkBody: unknown;
    server.use(
      http.get(`${BASE}/v1/studio/artists/${artistId}`, async () => {
        await artistReady;
        return HttpResponse.json(artist);
      }),
      http.post(`${BASE}/v1/studio/cast`, async ({ request }) => {
        createBody = await request.json();
        return HttpResponse.json(member, { status: 201 });
      }),
      http.patch(`${BASE}/v1/studio/artists/${artistId}`, async ({ request }) => {
        linkBody = await request.json();
        return HttpResponse.json({ ...artist, performer_cast_member_id: member.id });
      }),
    );
    mount();
    const name = screen.getByLabelText(m.studio_cast_name_label());
    await fireEvent.input(name, { target: { value: 'My version' } });
    finishArtist();
    await screen.findByText(m.studio_cast_performer_hint());
    expect((name as HTMLInputElement).value).toBe('My version');
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_new_member() }));
    await waitFor(() =>
      expect(createBody).toEqual({ name: 'My version', appearance: null, description: null }),
    );
    await waitFor(() => expect(linkBody).toEqual({ performer_cast_member_id: member.id }));
    await waitFor(() => expect(goto).toHaveBeenCalledWith(`/app/cast/${member.id}`));
  });

  it('first link shows no failure panel', async () => {
    const artistId = '00000000-0000-4000-8000-000000000093';
    const artist = makeArtist({ id: artistId, name: 'Mira Vale' });
    const member = makeCastMember({
      id: '00000000-0000-4000-8000-000000000094',
      name: 'Mira',
    });
    let patches = 0;
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get(`${BASE}/v1/studio/artists/${artistId}`, () => HttpResponse.json(artist)),
      http.post(`${BASE}/v1/studio/cast`, () => HttpResponse.json(member, { status: 201 })),
      http.patch(`${BASE}/v1/studio/artists/${artistId}`, async () => {
        patches += 1;
        await held;
        return HttpResponse.json({ ...artist, performer_cast_member_id: member.id });
      }),
    );
    state.setUrl(new URL(`http://localhost/app/cast/new?performer_for=${artistId}`));
    mount();
    await screen.findByText(m.studio_cast_performer_hint());
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_new_member() }));
    await waitFor(() => expect(patches).toBe(1));
    expect(screen.queryByText(m.studio_cast_performer_error())).toBeNull();
    expect(screen.queryByRole('button', { name: m.studio_cast_linking() })).toBeNull();
    release();
    await waitFor(() => expect(goto).toHaveBeenCalledWith(`/app/cast/${member.id}`));
  });

  it('keeps the link-failed panel while retrying', async () => {
    const artistId = '00000000-0000-4000-8000-000000000084';
    const artist = makeArtist({ id: artistId, name: 'Mira Vale' });
    const member = makeCastMember({
      id: '00000000-0000-4000-8000-000000000085',
      name: 'Mira Vale',
    });
    let linkRequests = 0;
    let releaseLink!: (response: Response) => void;
    const retryResponse = new Promise<Response>((resolve) => {
      releaseLink = resolve;
    });
    server.use(
      http.get(`${BASE}/v1/studio/artists/${artistId}`, () => HttpResponse.json(artist)),
      http.post(`${BASE}/v1/studio/cast`, () => HttpResponse.json(member, { status: 201 })),
      http.patch(`${BASE}/v1/studio/artists/${artistId}`, () => {
        linkRequests += 1;
        if (linkRequests === 1)
          return HttpResponse.json(
            { error: 'temporarily_unavailable', message: 'offline', status_code: 503 },
            { status: 503 },
          );
        return retryResponse;
      }),
    );
    state.setUrl(new URL(`http://localhost/app/cast/new?performer_for=${artistId}`));
    mount();
    await screen.findByText(m.studio_cast_performer_hint());
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_new_member() }));
    await screen.findByRole('button', { name: m.studio_cast_try_linking_again() });
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_try_linking_again() }));

    const linking = await screen.findByRole('button', { name: m.studio_cast_linking() });
    expect((linking as HTMLButtonElement).disabled).toBe(true);
    expect(linking.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('link', { name: m.studio_cast_open_member() })).toBeTruthy();
    expect(screen.queryByLabelText(m.studio_cast_name_label())).toBeNull();

    releaseLink(
      new Response(JSON.stringify({ ...artist, performer_cast_member_id: member.id }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    await waitFor(() => expect(goto).toHaveBeenCalledWith(`/app/cast/${member.id}`));
    expect(linkRequests).toBe(2);
  });
});
