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

const A = '00000000-0000-4000-8000-0000000006a1';
const B = '00000000-0000-4000-8000-0000000006b1';
const routeState = vi.hoisted(() => ({
  url: new URL('http://localhost/app/cast/new'),
  listeners: [] as Array<(value: { url: URL }) => void>,
  set(search: string) {
    this.url = new URL(`http://localhost/app/cast/new${search}`);
    for (const listener of this.listeners) listener({ url: this.url });
  },
}));
const goto = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const addToast = vi.hoisted(() => vi.fn());

vi.mock('$app/stores', () => ({
  page: {
    subscribe: (run: (value: { url: URL }) => void) => {
      routeState.listeners.push(run);
      run({ url: routeState.url });
      return () => {
        routeState.listeners = routeState.listeners.filter((listener) => listener !== run);
      };
    },
  },
}));
vi.mock('$app/navigation', () => ({ goto }));
vi.mock('$lib/stores/toasts', () => ({ addToast }));
import Page from './new/+page.svelte';

afterEach(() => {
  cleanup();
  server.resetHandlers();
});
beforeEach(() => {
  routeState.set('');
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

function delayedCreate() {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let posted!: () => void;
  const seen = new Promise<void>((resolve) => (posted = resolve));
  const member = makeCastMember({
    id: '00000000-0000-4000-8000-0000000006c1',
    name: 'Alpha',
  });
  server.use(
    http.post(`${BASE}/v1/studio/cast`, async () => {
      posted();
      await held;
      return HttpResponse.json(member, { status: 201 });
    }),
  );
  return { release, seen, member };
}

describe('cast create route context', () => {
  it('rejects an invalid performer_for value', async () => {
    let artistRequests = 0;
    server.use(
      http.get(`${BASE}/v1/studio/artists/:id`, () => {
        artistRequests += 1;
        return HttpResponse.json({});
      }),
    );
    routeState.set('?performer_for=not-a-uuid');
    mount();
    expect(await screen.findByRole('heading', { name: m.studio_cast_new_member() })).toBeTruthy();
    expect(artistRequests).toBe(0);
  });

  it('link goes to the submitted artist after performer_for changes', async () => {
    const artist = makeArtist({ id: A, name: 'Alpha' });
    const { patched, release } = await setupDelayedFlow(artist);
    routeState.set(`?performer_for=${B}`);
    release();
    await waitFor(() => expect(patched.length).toBeGreaterThan(0));
    expect(patched).toEqual([A]);
    expect(addToast).toHaveBeenCalledWith({
      type: 'success',
      message: m.studio_cast_performer_created({ name: 'Alpha' }),
    });
  });

  it('leaving performer mode still links the submitted artist', async () => {
    const artist = makeArtist({ id: A, name: 'Alpha' });
    const { patched, release } = await setupDelayedFlow(artist);
    routeState.set('');
    release();
    await waitFor(() => expect(patched.length).toBeGreaterThan(0));
    expect(patched).toEqual([A]);
  });

  it('the old flow does not navigate away from the newer form', async () => {
    const artist = makeArtist({ id: A, name: 'Alpha' });
    const { release } = await setupDelayedFlow(artist);
    routeState.set(`?performer_for=${B}`);
    await screen.findByRole('heading', {
      name: m.studio_cast_performer_for_artist({ name: 'Beta' }),
    });
    release();
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith({
        type: 'success',
        message: m.studio_cast_performer_created({ name: 'Alpha' }),
      }),
    );
    expect(goto).not.toHaveBeenCalled();
  });

  it('a plain create finishing after a route change only toasts', async () => {
    const { release, seen } = delayedCreate();
    server.use(
      http.get(`${BASE}/v1/studio/artists/${B}`, () =>
        HttpResponse.json(makeArtist({ id: B, name: 'Beta' })),
      ),
    );
    mount();
    await fireEvent.input(screen.getByLabelText(m.studio_cast_name_label()), {
      target: { value: 'Alpha' },
    });
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_new_member() }));
    await seen;

    routeState.set(`?performer_for=${B}`);
    await screen.findByRole('heading', {
      name: m.studio_cast_performer_for_artist({ name: 'Beta' }),
    });
    release();
    await waitFor(() =>
      expect(addToast).toHaveBeenCalledWith({
        type: 'success',
        message: m.studio_cast_member_created({ name: 'Alpha' }),
      }),
    );
    expect(goto).not.toHaveBeenCalled();
  });

  it('a new performer_for shows a fresh form', async () => {
    const alpha = makeArtist({ id: A, name: 'Alpha' });
    const beta = makeArtist({ id: B, name: 'Beta' });
    const member = makeCastMember({ id: '00000000-0000-4000-8000-0000000006c2', name: 'Alpha' });
    server.use(
      http.get(`${BASE}/v1/studio/artists/${A}`, () => HttpResponse.json(alpha)),
      http.get(`${BASE}/v1/studio/artists/${B}`, () => HttpResponse.json(beta)),
      http.post(`${BASE}/v1/studio/cast`, () => HttpResponse.json(member, { status: 201 })),
      http.patch(`${BASE}/v1/studio/artists/${A}`, () =>
        HttpResponse.json(
          { error: 'temporarily_unavailable', message: 'offline', status_code: 503 },
          { status: 503 },
        ),
      ),
    );
    routeState.set(`?performer_for=${A}`);
    mount();
    await screen.findByText(m.studio_cast_performer_hint());
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_new_member() }));
    await screen.findByRole('button', { name: m.studio_cast_try_linking_again() });

    routeState.set(`?performer_for=${B}`);
    await screen.findByRole('heading', {
      name: m.studio_cast_performer_for_artist({ name: 'Beta' }),
    });
    expect(screen.queryByRole('button', { name: m.studio_cast_try_linking_again() })).toBeNull();
    expect((screen.getByLabelText(m.studio_cast_name_label()) as HTMLInputElement).value).toBe(
      'Beta',
    );
  });
});

async function setupDelayedFlow(artist: ReturnType<typeof makeArtist>) {
  const { release, seen } = delayedCreate();
  const patched: string[] = [];
  server.use(
    http.get(`${BASE}/v1/studio/artists/:id`, ({ params }) =>
      HttpResponse.json(
        params.id === artist.id ? artist : makeArtist({ id: String(params.id), name: 'Beta' }),
      ),
    ),
    http.patch(`${BASE}/v1/studio/artists/:id`, ({ params }) => {
      patched.push(String(params.id));
      return HttpResponse.json({
        ...artist,
        performer_cast_member_id: '00000000-0000-4000-8000-0000000006c1',
      });
    }),
    http.patch(`${BASE}/v1/studio/artists/`, () => {
      patched.push('<empty>');
      return HttpResponse.json({}, { status: 404 });
    }),
  );
  routeState.set(`?performer_for=${artist.id}`);
  mount();
  await screen.findByText(m.studio_cast_performer_hint());
  await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_new_member() }));
  await seen;
  return { patched, release };
}
