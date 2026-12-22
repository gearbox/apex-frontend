import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import {
  makeCastLook,
  makeCastMember,
  makeCastReference,
} from '../../../../mocks/factories/studio';
import { addMockCastMember, getMockCastMember } from '../../../../mocks/fixtures/studioCast';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import CastLooksHarness from '../../../../tests/CastLooksHarness.svelte';
import { studioKeys } from '$lib/queries/studio';
import {
  castLookNameTakenHandler,
  castLookNotFoundHandler,
} from '../../../../mocks/handlers/studio-cast';
import * as m from '$paraglide/messages';
import * as toastStore from '$lib/stores/toasts';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function memberFixture(overrides: Partial<ReturnType<typeof makeCastMember>> = {}) {
  return makeCastMember({
    id: '00000000-0000-4000-8000-000000000901',
    references: [
      makeCastReference({ id: 'look-ref-1', position: 0, label: 'Face' }),
      makeCastReference({ id: 'look-ref-2', position: 1, label: 'Profile' }),
    ],
    ...overrides,
  });
}

function mount(member: ReturnType<typeof makeCastMember>, memberGone = false) {
  addMockCastMember(member);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  client.setQueryData(studioKeys.castMember(member.id), member);
  const view = render(QueryHarness, {
    props: {
      component: CastLooksHarness as Component<object>,
      componentProps: { memberId: member.id, memberGone },
      client,
    },
  });
  return { ...view, client };
}

async function openLookMenu(name: string) {
  await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_look_actions({ name }) }));
}

describe('CastLooksSection', () => {
  it('creates a look in position order and displays the result in name order', async () => {
    const member = memberFixture({
      looks: [makeCastLook({ id: 'z-look', name: 'Zebra', reference_ids: ['look-ref-1'] })],
    });
    const { client } = mount(member);
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_new_look() }));
    await fireEvent.input(screen.getByLabelText(m.studio_cast_look_name()), {
      target: { value: '  amber  era ' },
    });
    await fireEvent.click(screen.getByLabelText('Profile'));
    await fireEvent.click(screen.getByRole('button', { name: m.common_save() }));

    await waitFor(() =>
      expect(
        client
          .getQueryData<typeof member>(studioKeys.castMember(member.id))
          ?.looks.map((look) => look.name),
      ).toEqual(['amber era', 'Zebra']),
    );
    const saved = client.getQueryData<typeof member>(studioKeys.castMember(member.id));
    expect(saved?.looks.map((look) => look.name)).toEqual(['amber era', 'Zebra']);
    expect(saved?.looks[0]?.reference_ids).toEqual(['look-ref-2']);
    expect(screen.getByText(m.studio_cast_look_references_count({ count: '1' }))).toBeTruthy();
    client.clear();
  });

  it('shows empty looks and opens Edit with no reference selected', async () => {
    const look = makeCastLook({ id: 'empty-look', name: 'Bald', reference_ids: [] });
    const { client } = mount(memberFixture({ looks: [look] }));
    expect(screen.getByText(m.studio_cast_look_empty())).toBeTruthy();
    expect(screen.getByText(m.studio_cast_look_empty_note())).toBeTruthy();
    await openLookMenu('Bald');
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_cast_look_edit() }));
    expect(screen.getByRole('heading', { name: m.studio_cast_look_edit() })).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: m.common_save() }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getByText(m.studio_cast_look_select_reference())).toBeTruthy();
    client.clear();
  });

  it('rekeys the sheet when editing another look', async () => {
    const member = memberFixture({
      looks: [
        makeCastLook({ id: 'first-look', name: 'First', reference_ids: ['look-ref-1'] }),
        makeCastLook({ id: 'second-look', name: 'Second', reference_ids: ['look-ref-2'] }),
      ],
    });
    const { client } = mount(member);
    await openLookMenu('First');
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_cast_look_edit() }));
    expect((screen.getByLabelText(m.studio_cast_look_name()) as HTMLInputElement).value).toBe(
      'First',
    );
    await fireEvent.click(screen.getByRole('button', { name: m.common_cancel() }));
    await openLookMenu('Second');
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_cast_look_edit() }));
    expect((screen.getByLabelText(m.studio_cast_look_name()) as HTMLInputElement).value).toBe(
      'Second',
    );
    client.clear();
  });

  it('disables New look when there are no references or 12 looks', () => {
    const noReferences = mount(makeCastMember({ id: 'no-refs', references: [], looks: [] }));
    expect(
      (screen.getByRole('button', { name: m.studio_cast_new_look() }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(screen.getByText(m.studio_cast_look_add_reference_first())).toBeTruthy();
    noReferences.unmount();
    noReferences.client.clear();

    const references = [makeCastReference({ id: 'cap-ref', position: 0 })];
    const atCap = mount(
      makeCastMember({
        id: 'look-cap',
        references,
        looks: Array.from({ length: 12 }, (_, index) =>
          makeCastLook({
            id: `cap-look-${index}`,
            name: `Look ${index}`,
            reference_ids: ['cap-ref'],
          }),
        ),
      }),
    );
    expect(
      (screen.getByRole('button', { name: m.studio_cast_new_look() }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(screen.getByText(m.studio_cast_looks_limit({ count: '12' }))).toBeTruthy();
    atCap.client.clear();
  });

  it('sends only changed edit fields and sends no request for a reordered unchanged set', async () => {
    const look = makeCastLook({
      id: 'edit-only-name',
      name: 'Stage',
      reference_ids: ['look-ref-1', 'look-ref-2'],
    });
    const member = memberFixture({ looks: [look] });
    const bodies: unknown[] = [];
    server.use(
      http.patch(
        `${BASE}/v1/studio/cast/:member_id/looks/:look_id`,
        async ({ params, request }) => {
          const body = (await request.json()) as { name?: string; reference_ids?: string[] };
          bodies.push(body);
          const stored = getMockCastMember(String(params.member_id))?.looks.find(
            (item) => item.id === params.look_id,
          );
          if (stored) Object.assign(stored, body);
          return HttpResponse.json({ ...(stored ?? look), ...body });
        },
      ),
    );
    const mounted = mount(member);
    const { client } = mounted;

    await openLookMenu('Stage');
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_cast_look_edit() }));
    await fireEvent.input(screen.getByLabelText(m.studio_cast_look_name()), {
      target: { value: 'Tour' },
    });
    await fireEvent.click(screen.getByLabelText('Profile'));
    await fireEvent.click(screen.getByLabelText('Profile'));
    await fireEvent.click(screen.getByRole('button', { name: m.common_save() }));
    await waitFor(() => expect(bodies).toEqual([{ name: 'Tour' }]));
    mounted.unmount();
    client.clear();

    const unchangedLook = makeCastLook({
      id: 'unchanged-set',
      name: 'Tour',
      reference_ids: ['look-ref-1', 'look-ref-2'],
    });
    const unchangedMember = memberFixture({
      id: '00000000-0000-4000-8000-000000000902',
      looks: [unchangedLook],
    });
    const unchanged = mount(unchangedMember);
    const noChangeRequestCount = bodies.length;
    await openLookMenu('Tour');
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_cast_look_edit() }));
    await fireEvent.click(screen.getByLabelText('Face'));
    await fireEvent.click(screen.getByLabelText('Face'));
    await fireEvent.click(screen.getByRole('button', { name: m.common_save() }));
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: m.studio_cast_look_edit() })).toBeNull(),
    );
    expect(bodies).toHaveLength(noChangeRequestCount);
    unchanged.client.clear();
  });

  it('edit saves what the sheet shows after a concurrent change', async () => {
    const look = makeCastLook({
      id: 'concurrent-edit',
      name: 'Stage',
      reference_ids: ['look-ref-1'],
    });
    const member = memberFixture({ looks: [look] });
    const bodies: unknown[] = [];
    server.use(
      http.patch(`${BASE}/v1/studio/cast/:member_id/looks/:look_id`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        bodies.push(body);
        return HttpResponse.json({ ...look, ...body });
      }),
    );
    const mounted = mount(member);
    await openLookMenu('Stage');
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_cast_look_edit() }));
    mounted.client.setQueryData(studioKeys.castMember(member.id), {
      ...member,
      looks: [{ ...look, name: 'Tour', reference_ids: ['look-ref-1', 'look-ref-2'] }],
    });
    await waitFor(() =>
      expect(screen.getByText(m.studio_cast_look_changed_elsewhere())).toBeTruthy(),
    );
    await fireEvent.click(screen.getByRole('button', { name: m.common_save() }));
    await waitFor(() => expect(bodies).toEqual([{ name: 'Stage', reference_ids: ['look-ref-1'] }]));
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: m.studio_cast_look_edit() })).toBeNull(),
    );
    mounted.client.clear();
  });

  it('sends nothing when the sheet matches the cached look', async () => {
    const look = makeCastLook({
      id: 'match-cached-look',
      name: 'Stage',
      reference_ids: ['look-ref-1'],
    });
    const member = memberFixture({ looks: [look] });
    let requests = 0;
    server.use(
      http.patch(`${BASE}/v1/studio/cast/:member_id/looks/:look_id`, () => {
        requests += 1;
        return HttpResponse.json(look);
      }),
    );
    const mounted = mount(member);
    await openLookMenu('Stage');
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_cast_look_edit() }));
    mounted.client.setQueryData(studioKeys.castMember(member.id), {
      ...member,
      looks: [{ ...look, name: 'Tour', reference_ids: ['look-ref-1', 'look-ref-2'] }],
    });
    await waitFor(() =>
      expect(screen.getByText(m.studio_cast_look_changed_elsewhere())).toBeTruthy(),
    );
    await fireEvent.input(screen.getByLabelText(m.studio_cast_look_name()), {
      target: { value: 'Tour' },
    });
    await fireEvent.click(screen.getByLabelText('Profile'));
    await fireEvent.click(screen.getByRole('button', { name: m.common_save() }));
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: m.studio_cast_look_edit() })).toBeNull(),
    );
    expect(requests).toBe(0);
    mounted.client.clear();
  });

  it('removes a look from cache and closes when it was deleted elsewhere', async () => {
    const look = makeCastLook({ id: 'missing-look', name: 'Stage', reference_ids: ['look-ref-1'] });
    const member = memberFixture({ looks: [look] });
    // The API detail already reflects the concurrent delete, while the component cache is stale.
    addMockCastMember({ ...member, looks: [] });
    server.use(castLookNotFoundHandler);
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    client.setQueryData(studioKeys.castMember(member.id), member);
    render(QueryHarness, {
      props: {
        component: CastLooksHarness as Component<object>,
        componentProps: { memberId: member.id, memberGone: false },
        client,
      },
    });
    const toast = vi.spyOn(toastStore, 'addToast');
    await openLookMenu('Stage');
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_cast_look_edit() }));
    await fireEvent.input(screen.getByLabelText(m.studio_cast_look_name()), {
      target: { value: 'Tour' },
    });
    await fireEvent.click(screen.getByRole('button', { name: m.common_save() }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        type: 'info',
        message: m.studio_cast_look_deleted_elsewhere(),
      }),
    );
    await waitFor(() =>
      expect(client.getQueryData<typeof member>(studioKeys.castMember(member.id))?.looks).toEqual(
        [],
      ),
    );
    expect(screen.queryByRole('heading', { name: m.studio_cast_look_edit() })).toBeNull();
    client.clear();
  });

  it('only toasts when an edit error arrives after the page session ends', async () => {
    const look = makeCastLook({ id: 'late-look', name: 'Stage', reference_ids: ['look-ref-1'] });
    const member = memberFixture({ looks: [look] });
    let releaseRequest!: () => void;
    let requestStarted!: () => void;
    const requestSeen = new Promise<void>((resolve) => {
      requestStarted = resolve;
    });
    const responseGate = new Promise<void>((resolve) => {
      releaseRequest = resolve;
    });
    server.use(
      http.patch(`${BASE}/v1/studio/cast/:member_id/looks/:look_id`, async () => {
        requestStarted();
        await responseGate;
        return HttpResponse.json(
          { error: 'cast_look_name_taken', message: 'taken', status_code: 409 },
          { status: 409 },
        );
      }),
    );
    const mounted = mount(member);
    const toast = vi.spyOn(toastStore, 'addToast');
    await openLookMenu('Stage');
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_cast_look_edit() }));
    await fireEvent.input(screen.getByLabelText(m.studio_cast_look_name()), {
      target: { value: 'Tour' },
    });
    await fireEvent.click(screen.getByRole('button', { name: m.common_save() }));
    await requestSeen;
    mounted.unmount();
    releaseRequest();
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        type: 'error',
        message: m.studio_cast_look_name_taken(),
      }),
    );
    mounted.client.clear();
  });

  it('maps a name conflict under the name', async () => {
    const mounted = mount(memberFixture());
    server.use(castLookNameTakenHandler);
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_new_look() }));
    const name = screen.getByLabelText(m.studio_cast_look_name()) as HTMLInputElement;
    await fireEvent.input(name, { target: { value: 'Stage' } });
    await fireEvent.click(screen.getByLabelText('Face'));
    await fireEvent.click(screen.getByRole('button', { name: m.common_save() }));

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(m.studio_cast_look_name_taken()),
    );
    expect(name.value).toBe('Stage');
    expect(screen.getByRole('heading', { name: m.studio_cast_look_new_title() })).toBeTruthy();
    mounted.client.clear();
  });

  it('refreshes the member after a stale reference', async () => {
    const member = memberFixture();
    let memberGets = 0;
    server.use(
      http.get(`${BASE}/v1/studio/cast/:member_id`, () => {
        memberGets += 1;
        return HttpResponse.json(member);
      }),
      http.post(`${BASE}/v1/studio/cast/:member_id/looks`, () =>
        HttpResponse.json(
          {
            error: 'document_invalid',
            message: 'Reference not found.',
            status_code: 422,
            detail: { issues: [{ path: 'reference_ids[0]', code: 'reference_not_found' }] },
          },
          { status: 422 },
        ),
      ),
    );
    const mounted = mount(member);
    await waitFor(() => expect(memberGets).toBeGreaterThan(0));
    const initialGets = memberGets;
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_new_look() }));
    await fireEvent.input(screen.getByLabelText(m.studio_cast_look_name()), {
      target: { value: 'Stage' },
    });
    await fireEvent.click(screen.getByLabelText('Face'));
    await fireEvent.click(screen.getByRole('button', { name: m.common_save() }));

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain(
        m.studio_cast_look_references_changed(),
      ),
    );
    await waitFor(() => expect(memberGets).toBeGreaterThan(initialGets));
    mounted.client.clear();
  });

  it('shows the look cap in the sheet', async () => {
    const mounted = mount(memberFixture());
    server.use(
      http.post(`${BASE}/v1/studio/cast/:member_id/looks`, () =>
        HttpResponse.json(
          {
            error: 'cast_limit_reached',
            message: 'Look limit reached.',
            status_code: 409,
            detail: { kind: 'looks' },
          },
          { status: 409 },
        ),
      ),
    );
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_new_look() }));
    await fireEvent.input(screen.getByLabelText(m.studio_cast_look_name()), {
      target: { value: 'Stage' },
    });
    await fireEvent.click(screen.getByLabelText('Face'));
    await fireEvent.click(screen.getByRole('button', { name: m.common_save() }));

    expect((await screen.findByRole('alert')).textContent).toContain(
      m.studio_cast_looks_limit({ count: '12' }),
    );
    expect(screen.getByRole('heading', { name: m.studio_cast_look_new_title() })).toBeTruthy();
    mounted.client.clear();
  });

  it('deletes a look after confirming', async () => {
    const look = makeCastLook({
      id: 'delete-success',
      name: 'Stage',
      reference_ids: ['look-ref-1'],
    });
    const member = memberFixture({ looks: [look] });
    const mounted = mount(member);
    const toast = vi.spyOn(toastStore, 'addToast');
    await openLookMenu('Stage');
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_cast_look_delete() }));
    expect(screen.getByRole('dialog').textContent).toContain(
      m.studio_cast_look_delete_confirm({ name: 'Stage' }),
    );
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_look_delete() }));

    await waitFor(() =>
      expect(
        mounted.client.getQueryData<typeof member>(studioKeys.castMember(member.id))?.looks,
      ).toEqual([]),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(toast).toHaveBeenCalledWith({
      type: 'success',
      message: m.studio_cast_look_deleted(),
    });
    mounted.client.clear();
  });

  it('delete of a look deleted elsewhere closes the dialog', async () => {
    const look = makeCastLook({
      id: 'delete-missing',
      name: 'Stage',
      reference_ids: ['look-ref-1'],
    });
    const member = memberFixture({ looks: [look] });
    addMockCastMember({ ...member, looks: [] });
    server.use(castLookNotFoundHandler);
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    client.setQueryData(studioKeys.castMember(member.id), member);
    render(QueryHarness, {
      props: {
        component: CastLooksHarness as Component<object>,
        componentProps: { memberId: member.id, memberGone: false },
        client,
      },
    });
    const toast = vi.spyOn(toastStore, 'addToast');
    await openLookMenu('Stage');
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_cast_look_delete() }));
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_look_delete() }));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        type: 'info',
        message: m.studio_cast_look_deleted_elsewhere(),
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(client.getQueryData<typeof member>(studioKeys.castMember(member.id))?.looks).toEqual([]);
    client.clear();
  });

  it('delete failure stays in the dialog', async () => {
    const look = makeCastLook({ id: 'delete-fails', name: 'Stage', reference_ids: ['look-ref-1'] });
    const mounted = mount(memberFixture({ looks: [look] }));
    server.use(
      http.delete(`${BASE}/v1/studio/cast/:member_id/looks/:look_id`, () =>
        HttpResponse.json(
          { error: 'internal_error', message: 'failed', status_code: 500 },
          { status: 500 },
        ),
      ),
    );
    await openLookMenu('Stage');
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_cast_look_delete() }));
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_look_delete() }));

    expect((await screen.findByRole('alert')).textContent).toContain(
      m.studio_cast_look_save_error(),
    );
    expect(screen.getByRole('dialog')).toBeTruthy();
    mounted.client.clear();
  });

  it('create on a deleted member keeps the draft locked', async () => {
    const member = memberFixture();
    let deleted = false;
    server.use(
      http.get(`${BASE}/v1/studio/cast/:member_id`, () =>
        deleted
          ? HttpResponse.json(
              { error: 'cast_member_not_found', message: 'missing', status_code: 404 },
              { status: 404 },
            )
          : HttpResponse.json(member),
      ),
      http.post(`${BASE}/v1/studio/cast/:member_id/looks`, () => {
        deleted = true;
        return HttpResponse.json(
          { error: 'cast_member_not_found', message: 'missing', status_code: 404 },
          { status: 404 },
        );
      }),
    );
    const mounted = mount(member);
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_new_look() }));
    await fireEvent.input(screen.getByLabelText(m.studio_cast_look_name()), {
      target: { value: 'Keep this draft' },
    });
    await fireEvent.click(screen.getByLabelText('Face'));
    await fireEvent.click(screen.getByRole('button', { name: m.common_save() }));

    expect((await screen.findByRole('alert')).textContent).toContain(m.studio_cast_member_gone());
    expect((screen.getByLabelText(m.studio_cast_look_name()) as HTMLInputElement).value).toBe(
      'Keep this draft',
    );
    expect((screen.getByLabelText(m.studio_cast_look_name()) as HTMLInputElement).readOnly).toBe(
      true,
    );
    expect((screen.getByLabelText('Face') as HTMLInputElement).disabled).toBe(true);
    expect(
      (screen.getByRole('button', { name: m.common_save() }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: m.common_cancel() }) as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(screen.getByRole('heading', { name: m.studio_cast_look_new_title() })).toBeTruthy();
    mounted.client.clear();
  });

  it('member deleted while the sheet is open locks it', async () => {
    const member = memberFixture();
    const mounted = mount(member);
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_new_look() }));
    await fireEvent.input(screen.getByLabelText(m.studio_cast_look_name()), {
      target: { value: 'Keep this draft' },
    });
    await mounted.rerender({
      component: CastLooksHarness as Component<object>,
      componentProps: { memberId: member.id, memberGone: true },
      client: mounted.client,
    });

    expect(screen.getByRole('alert').textContent).toContain(m.studio_cast_member_gone());
    expect((screen.getByLabelText(m.studio_cast_look_name()) as HTMLInputElement).value).toBe(
      'Keep this draft',
    );
    expect((screen.getByLabelText(m.studio_cast_look_name()) as HTMLInputElement).readOnly).toBe(
      true,
    );
    expect((screen.getByLabelText('Face') as HTMLInputElement).disabled).toBe(true);
    expect(
      (screen.getByRole('button', { name: m.common_save() }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: m.common_cancel() }) as HTMLButtonElement).disabled,
    ).toBe(false);
    mounted.client.clear();
  });

  it('delete on a deleted member closes the dialog', async () => {
    const look = makeCastLook({
      id: 'member-gone-look',
      name: 'Stage',
      reference_ids: ['look-ref-1'],
    });
    const member = memberFixture({ looks: [look] });
    let deleted = false;
    server.use(
      http.get(`${BASE}/v1/studio/cast/:member_id`, () =>
        deleted
          ? HttpResponse.json(
              { error: 'cast_member_not_found', message: 'missing', status_code: 404 },
              { status: 404 },
            )
          : HttpResponse.json(member),
      ),
      http.delete(`${BASE}/v1/studio/cast/:member_id/looks/:look_id`, () => {
        deleted = true;
        return HttpResponse.json(
          { error: 'cast_member_not_found', message: 'missing', status_code: 404 },
          { status: 404 },
        );
      }),
    );
    const missingMember = mount(member);
    await openLookMenu('Stage');
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_cast_look_delete() }));
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_look_delete() }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    missingMember.unmount();
    missingMember.client.clear();

    deleted = false;
    const stillThere = mount(member);
    await openLookMenu('Stage');
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_cast_look_delete() }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    await stillThere.rerender({
      component: CastLooksHarness as Component<object>,
      componentProps: { memberId: member.id, memberGone: true },
      client: stillThere.client,
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    stillThere.client.clear();
  });

  it('disables New look and each look menu for a gone member', () => {
    const look = makeCastLook({ id: 'gone-look', name: 'Stage', reference_ids: ['look-ref-1'] });
    const { client } = mount(memberFixture({ looks: [look] }), true);
    expect(
      (screen.getByRole('button', { name: m.studio_cast_new_look() }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (
        screen.getByRole('button', {
          name: m.studio_cast_look_actions({ name: 'Stage' }),
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    client.clear();
  });
});
