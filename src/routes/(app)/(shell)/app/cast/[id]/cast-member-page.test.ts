import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { get } from 'svelte/store';
import { http, HttpResponse } from 'msw';
import { server } from '../../../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../../../mocks/config';
import {
  makeCastLook,
  makeCastMember,
  makeCastReference,
} from '../../../../../../mocks/factories/studio';
import QueryHarness from '../../../../../../tests/QueryHarness.svelte';
import type { Component } from 'svelte';
import * as m from '$paraglide/messages';
import { studioKeys } from '$lib/queries/studio';
import { clearToasts, toasts } from '$lib/stores/toasts';
import { ROUTES } from '$lib/utils/routes';
import CastMemberPage from '../../../../../../lib/components/studio/cast/CastMemberPage.svelte';

const navigation = vi.hoisted(() => ({ goto: vi.fn() }));
vi.mock('$app/navigation', () => ({ goto: navigation.goto }));

const routeState = vi.hoisted(() => ({
  page: { params: { id: 'cast-a' }, url: new URL('http://localhost/app/cast/cast-a') },
  listeners: [] as Array<(value: { params: { id: string }; url: URL }) => void>,
  setPage(id: string) {
    this.page = { params: { id }, url: new URL(`http://localhost/app/cast/${id}`) };
    for (const listener of this.listeners) listener(this.page);
  },
}));
vi.mock('$app/stores', () => ({
  page: {
    subscribe: (run: (value: typeof routeState.page) => void) => {
      routeState.listeners.push(run);
      run(routeState.page);
      return () => {
        routeState.listeners = routeState.listeners.filter((listener) => listener !== run);
      };
    },
  },
}));

import RoutePage from './+page.svelte';

afterEach(() => {
  cleanup();
  server.resetHandlers();
  clearToasts();
});
beforeEach(() => {
  routeState.setPage('cast-a');
  navigation.goto.mockReset();
  clearToasts();
});

function mount(component: Component<object>, componentProps: object = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(QueryHarness, { props: { component, componentProps, client } });
  return client;
}

describe('cast member page', () => {
  it('a 404 on refetch keeps the editor and the draft', async () => {
    const member = makeCastMember({ id: 'cast-gone-1', name: 'Ada' });
    let deleted = false;
    const gone = () =>
      HttpResponse.json(
        { error: 'cast_member_not_found', message: 'missing', status_code: 404 },
        { status: 404 },
      );
    server.use(
      http.get(`${BASE}/v1/studio/cast/${member.id}`, () =>
        deleted ? gone() : HttpResponse.json(member),
      ),
    );
    const client = mount(CastMemberPage as Component<object>, { id: member.id });
    await screen.findByRole('heading', { name: member.name });
    await fireEvent.click(screen.getByRole('button', { name: m.common_edit() }));
    await fireEvent.input(screen.getByLabelText(m.studio_cast_description_label()), {
      target: { value: 'unsaved draft' },
    });

    deleted = true;
    await client.refetchQueries({ queryKey: studioKeys.castMember(member.id) });
    await waitFor(() =>
      expect(client.getQueryState(studioKeys.castMember(member.id))?.status).toBe('error'),
    );

    expect(screen.queryByRole('heading', { name: m.studio_cast_not_found() })).toBeNull();
    expect(
      (screen.getByLabelText(m.studio_cast_description_label()) as HTMLTextAreaElement).value,
    ).toBe('unsaved draft');
  });

  it('a save that 404s keeps the draft', async () => {
    const member = makeCastMember({ id: 'cast-gone-2', name: 'Bo' });
    let deleted = false;
    const gone = () =>
      HttpResponse.json(
        { error: 'cast_member_not_found', message: 'missing', status_code: 404 },
        { status: 404 },
      );
    server.use(
      http.get(`${BASE}/v1/studio/cast/${member.id}`, () =>
        deleted ? gone() : HttpResponse.json(member),
      ),
      http.patch(`${BASE}/v1/studio/cast/${member.id}`, () => {
        deleted = true;
        return gone();
      }),
    );
    mount(CastMemberPage as Component<object>, { id: member.id });
    await screen.findByRole('heading', { name: member.name });
    await fireEvent.click(screen.getByRole('button', { name: m.common_edit() }));
    await fireEvent.input(screen.getByLabelText(m.studio_cast_description_label()), {
      target: { value: 'my text' },
    });
    await fireEvent.click(screen.getByRole('button', { name: m.common_save() }));

    await screen.findByText(m.studio_cast_member_gone());
    expect(screen.queryByRole('heading', { name: m.studio_cast_not_found() })).toBeNull();
    expect(
      (screen.getByLabelText(m.studio_cast_description_label()) as HTMLTextAreaElement).value,
    ).toBe('my text');
  });

  it('a gone member shows the gone notice without Retry', async () => {
    const member = makeCastMember({ id: 'cast-gone-3', name: 'Cy' });
    let deleted = false;
    const gone = () =>
      HttpResponse.json(
        { error: 'cast_member_not_found', message: 'missing', status_code: 404 },
        { status: 404 },
      );
    server.use(
      http.get(`${BASE}/v1/studio/cast/${member.id}`, () =>
        deleted ? gone() : HttpResponse.json(member),
      ),
    );
    const client = mount(CastMemberPage as Component<object>, { id: member.id });
    await screen.findByRole('heading', { name: member.name });
    deleted = true;
    await client.refetchQueries({ queryKey: studioKeys.castMember(member.id) });

    const notice = await screen.findByText(m.studio_cast_member_gone());
    expect(notice.closest('[role="status"]')).toBeTruthy();
    expect(screen.queryByRole('button', { name: m.common_retry() })).toBeNull();
    expect(screen.getAllByRole('link', { name: m.studio_cast_back() })).toHaveLength(2);
  });

  it('a gone member disables writes and keeps an open draft editable', async () => {
    const member = makeCastMember({
      id: 'cast-gone-disabled',
      name: 'Dee',
      references: [
        makeCastReference({ id: 'ref-gone-face', position: 0, label: 'Face' }),
        makeCastReference({ id: 'ref-gone-profile', position: 1, label: 'Profile' }),
      ],
    });
    let deleted = false;
    const gone = () =>
      HttpResponse.json(
        { error: 'cast_member_not_found', message: 'missing', status_code: 404 },
        { status: 404 },
      );
    server.use(
      http.get(`${BASE}/v1/studio/cast/${member.id}`, () =>
        deleted ? gone() : HttpResponse.json(member),
      ),
    );
    const client = mount(CastMemberPage as Component<object>, { id: member.id });
    await screen.findByRole('heading', { name: member.name });

    deleted = true;
    await client.refetchQueries({ queryKey: studioKeys.castMember(member.id) });
    await screen.findByText(m.studio_cast_member_gone());
    expect(
      (screen.getByRole('button', { name: m.common_edit() }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: m.studio_cast_add_reference() }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: m.studio_cast_delete_button() }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    await fireEvent.click(
      screen.getByRole('button', {
        name: m.studio_cast_reference_actions({ label: 'Face' }),
      }),
    );
    const menuItems = screen.getAllByRole('menuitem') as HTMLButtonElement[];
    expect(menuItems.length).toBeGreaterThan(0);
    expect(menuItems.every((item) => item.disabled)).toBe(true);

    deleted = false;
    await client.refetchQueries({ queryKey: studioKeys.castMember(member.id) });
    await waitFor(() => expect(screen.queryByText(m.studio_cast_member_gone())).toBeNull());
    await fireEvent.click(screen.getByRole('button', { name: m.common_edit() }));
    const description = screen.getByLabelText(m.studio_cast_description_label());
    await fireEvent.input(description, { target: { value: 'copyable draft' } });

    deleted = true;
    await client.refetchQueries({ queryKey: studioKeys.castMember(member.id) });
    await screen.findByText(m.studio_cast_member_gone());
    expect((description as HTMLTextAreaElement).value).toBe('copyable draft');
    expect((description as HTMLTextAreaElement).disabled).toBe(false);
    expect((description as HTMLTextAreaElement).readOnly).toBe(false);
    expect(
      (screen.getByRole('button', { name: m.common_save() }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('deleting an already deleted member finishes', async () => {
    const member = makeCastMember({ id: 'cast-delete-gone', name: 'Eli' });
    server.use(
      http.get(`${BASE}/v1/studio/cast/${member.id}`, () => HttpResponse.json(member)),
      http.delete(`${BASE}/v1/studio/cast/${member.id}`, () =>
        HttpResponse.json(
          { error: 'cast_member_not_found', message: 'missing', status_code: 404 },
          { status: 404 },
        ),
      ),
    );
    const client = mount(CastMemberPage as Component<object>, { id: member.id });
    await screen.findByRole('heading', { name: member.name });
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_delete_button() }));
    const dialog = screen.getByRole('dialog');
    await fireEvent.click(within(dialog).getByRole('button', { name: m.common_delete() }));

    await waitFor(() => expect(navigation.goto).toHaveBeenCalledWith(ROUTES.cast));
    expect(get(toasts)).toContainEqual({
      id: expect.any(String),
      type: 'success',
      message: m.studio_cast_already_deleted({ name: member.name }),
      durationMs: 4000,
    });
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(client.getQueryData(studioKeys.castMember(member.id))).toBeUndefined();
  });

  it('shows a specific not-found state for unknown members', async () => {
    server.use(
      http.get(`${BASE}/v1/studio/cast/unknown`, () =>
        HttpResponse.json(
          { error: 'cast_member_not_found', message: 'missing', status_code: 404 },
          { status: 404 },
        ),
      ),
    );
    mount(CastMemberPage as Component<object>, { id: 'unknown' });
    await screen.findByRole('heading', { name: m.studio_cast_not_found() });
    expect(screen.queryByText(m.studio_cast_load_error())).toBeNull();
  });

  it('patches only fields changed against the cached member', async () => {
    const member = makeCastMember({
      id: 'cast-edit',
      name: 'Mira',
      appearance: 'Tall',
      description: 'Original',
    });
    let patch: unknown;
    server.use(
      http.get(`${BASE}/v1/studio/cast/cast-edit`, () => HttpResponse.json(member)),
      http.patch(`${BASE}/v1/studio/cast/cast-edit`, async ({ request }) => {
        patch = await request.json();
        return HttpResponse.json({ ...member, appearance: 'Silver hair' });
      }),
    );
    mount(CastMemberPage as Component<object>, { id: member.id });
    await screen.findByRole('heading', { name: 'Mira' });
    await fireEvent.click(screen.getByRole('button', { name: m.common_edit() }));
    await fireEvent.input(screen.getByLabelText(m.studio_cast_appearance_label()), {
      target: { value: 'Silver hair' },
    });
    await fireEvent.click(screen.getByRole('button', { name: m.common_save() }));
    await waitFor(() => expect(patch).toEqual({ appearance: 'Silver hair' }));
    await waitFor(() => expect(screen.queryByText(m.studio_cast_saved_earlier())).toBeNull());
  });

  it('typing during save survives', async () => {
    const member = makeCastMember({
      id: 'cast-save-snapshot',
      name: 'Mira',
      appearance: 'Tall',
      description: 'Original',
    });
    let releasePatch!: (response: Response) => void;
    let patchBody: unknown;
    let resolveRequestSeen!: () => void;
    const requestSeen = new Promise<void>((resolve) => {
      resolveRequestSeen = resolve;
    });
    const pendingPatch = new Promise<Response>((resolve) => {
      releasePatch = resolve;
    });
    server.use(
      http.get(`${BASE}/v1/studio/cast/${member.id}`, () => HttpResponse.json(member)),
      http.patch(`${BASE}/v1/studio/cast/${member.id}`, async ({ request }) => {
        patchBody = await request.json();
        resolveRequestSeen();
        return pendingPatch;
      }),
    );
    mount(CastMemberPage as Component<object>, { id: member.id });
    await screen.findByRole('heading', { name: member.name });
    await fireEvent.click(screen.getByRole('button', { name: m.common_edit() }));
    const appearance = screen.getByLabelText(m.studio_cast_appearance_label());
    await fireEvent.input(appearance, { target: { value: 'Silver hair' } });
    await fireEvent.click(screen.getByRole('button', { name: m.common_save() }));
    await requestSeen;
    expect(patchBody).toEqual({ appearance: 'Silver hair' });

    await fireEvent.input(appearance, { target: { value: 'Darker silver' } });
    releasePatch(
      new Response(JSON.stringify({ ...member, appearance: 'Silver hair' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await screen.findByText(m.studio_cast_saved_earlier());
    expect(
      (screen.getByLabelText(m.studio_cast_appearance_label()) as HTMLTextAreaElement).value,
    ).toBe('Darker silver');
  });

  it('keeps the member page content after an invalid reorder response', async () => {
    const member = makeCastMember({
      id: 'cast-order',
      name: 'Mira',
      references: [
        makeCastReference({ id: 'ref-cover', position: 0, label: 'Face' }),
        makeCastReference({ id: 'ref-second', position: 1, label: 'Profile' }),
      ],
    });
    server.use(
      http.get(`${BASE}/v1/studio/cast/cast-order`, () => HttpResponse.json(member)),
      http.put(`${BASE}/v1/studio/cast/cast-order/references/order`, () =>
        HttpResponse.json(
          { error: 'invalid_order', message: 'order changed', status_code: 422 },
          { status: 422 },
        ),
      ),
    );
    mount(CastMemberPage as Component<object>, { id: member.id });
    await screen.findByText('Profile');
    await fireEvent.click(
      screen.getByRole('button', { name: m.studio_cast_reference_actions({ label: 'Profile' }) }),
    );
    await fireEvent.click(
      await screen.findByRole('menuitem', { name: m.studio_cast_reference_move_earlier() }),
    );
    await screen.findByText(m.studio_cast_order_changed());
    expect(screen.getByText('Face')).toBeTruthy();
    expect(screen.getByText('Profile')).toBeTruthy();
    expect(screen.queryByRole('button', { name: m.common_retry() })).toBeNull();
  });

  it('failed move retries the move', async () => {
    const member = makeCastMember({
      id: 'cast-order-retry',
      references: [
        makeCastReference({ id: 'ref-cover-retry', position: 0, label: 'Face' }),
        makeCastReference({ id: 'ref-second-retry', position: 1, label: 'Profile' }),
      ],
    });
    const requests: unknown[] = [];
    server.use(
      http.get(`${BASE}/v1/studio/cast/${member.id}`, () => HttpResponse.json(member)),
      http.put(`${BASE}/v1/studio/cast/${member.id}/references/order`, async ({ request }) => {
        requests.push(await request.json());
        return requests.length === 1
          ? HttpResponse.json(
              { error: 'temporarily_unavailable', message: 'offline', status_code: 503 },
              { status: 503 },
            )
          : HttpResponse.json(member);
      }),
    );
    mount(CastMemberPage as Component<object>, { id: member.id });
    await screen.findByText('Profile');
    await fireEvent.click(
      screen.getByRole('button', { name: m.studio_cast_reference_actions({ label: 'Profile' }) }),
    );
    await fireEvent.click(
      await screen.findByRole('menuitem', { name: m.studio_cast_reference_move_earlier() }),
    );
    await screen.findByRole('button', { name: m.common_try_again() });
    await fireEvent.click(screen.getByRole('button', { name: m.common_try_again() }));
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[0]).toEqual({ reference_ids: ['ref-second-retry', 'ref-cover-retry'] });
    expect(requests[1]).toEqual(requests[0]);
    expect(screen.queryByRole('button', { name: m.common_try_again() })).toBeNull();
  });

  it('remove confirm counts looks only when the reference is in a look', async () => {
    const used = makeCastReference({ id: 'ref-used-in-look', position: 0, label: 'Face' });
    const unused = makeCastReference({ id: 'ref-not-in-look', position: 1, label: 'Profile' });
    const member = makeCastMember({
      id: 'cast-reference-look-count',
      references: [used, unused],
      looks: [makeCastLook({ reference_ids: [used.id] })],
    });
    server.use(http.get(`${BASE}/v1/studio/cast/${member.id}`, () => HttpResponse.json(member)));
    mount(CastMemberPage as Component<object>, { id: member.id });
    await screen.findByText('Face');

    await fireEvent.click(
      screen.getByRole('button', { name: m.studio_cast_reference_actions({ label: 'Face' }) }),
    );
    await fireEvent.click(
      await screen.findByRole('menuitem', { name: m.studio_cast_reference_remove() }),
    );
    let dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain(
      m.studio_cast_reference_removed_from_looks({ count: '1' }),
    );
    await fireEvent.click(within(dialog).getByRole('button', { name: m.common_cancel() }));

    await fireEvent.click(
      screen.getByRole('button', { name: m.studio_cast_reference_actions({ label: 'Profile' }) }),
    );
    await fireEvent.click(
      await screen.findByRole('menuitem', { name: m.studio_cast_reference_remove() }),
    );
    dialog = screen.getByRole('dialog');
    expect(dialog.textContent).not.toContain(
      m.studio_cast_reference_removed_from_looks({ count: '1' }),
    );
  });

  it('remounts when the route member id changes', async () => {
    const memberA = makeCastMember({ id: 'cast-a', name: 'Member A' });
    const memberB = makeCastMember({ id: 'cast-b', name: 'Member B' });
    server.use(
      http.get(`${BASE}/v1/studio/cast/cast-a`, () => HttpResponse.json(memberA)),
      http.get(`${BASE}/v1/studio/cast/cast-b`, () => HttpResponse.json(memberB)),
    );
    mount(RoutePage as Component<object>);
    await screen.findByRole('heading', { name: 'Member A' });
    await fireEvent.click(screen.getByRole('button', { name: m.common_edit() }));
    await fireEvent.input(screen.getByLabelText(m.studio_cast_name_label()), {
      target: { value: 'A draft' },
    });
    routeState.setPage('cast-b');
    await screen.findByRole('heading', { name: 'Member B' });
    expect(screen.queryByText('A draft')).toBeNull();
    expect(screen.getByText('Member B')).toBeTruthy();
  });
});
