import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { makeLibraryAssetItem } from '../../../../mocks/factories/library';
import { makeCastMember, makeCastReference } from '../../../../mocks/factories/studio';
import { makeStandardImageMedia } from '../../../../mocks/factories/media';
import type { components } from '$lib/api/types';
import { registerMockLibraryAsset } from '../../../../mocks/fixtures/libraryAssets';
import { addMockCastMember } from '../../../../mocks/fixtures/studioCast';
import { studioKeys } from '$lib/queries/studio';
import * as toastStore from '$lib/stores/toasts';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import type { Component } from 'svelte';
import * as m from '$paraglide/messages';
import AddReferenceSheet from './AddReferenceSheet.svelte';
import { setLocale } from '$paraglide/runtime';

type CastReference = components['schemas']['CastReferenceOut'];

afterEach(() => {
  setLocale('en', { reload: false });
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const originalCreateObjectURL = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
const originalRevokeObjectURL = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');

beforeEach(() => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => 'blob:cast-reference-test'),
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
});

afterEach(() => {
  if (originalCreateObjectURL)
    Object.defineProperty(URL, 'createObjectURL', originalCreateObjectURL);
  else Reflect.deleteProperty(URL, 'createObjectURL');
  if (originalRevokeObjectURL)
    Object.defineProperty(URL, 'revokeObjectURL', originalRevokeObjectURL);
  else Reflect.deleteProperty(URL, 'revokeObjectURL');
  server.resetHandlers();
});

function mountSheet(
  member = makeCastMember(),
  mode: { kind: 'add' } | { kind: 'replace'; reference: CastReference } = { kind: 'add' },
) {
  addMockCastMember(member);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  client.setQueryData(studioKeys.castMember(member.id), member);
  const onclose = vi.fn();
  const view = render(QueryHarness, {
    props: {
      component: AddReferenceSheet as Component<object>,
      componentProps: { member, mode, onclose },
      client,
    },
  });
  return { ...view, client, onclose };
}

function registerLibraryAsset(assetRef: string, filename = 'reference.jpg') {
  const item = makeLibraryAssetItem({
    asset_ref: assetRef,
    source: 'upload',
    job_id: null,
    media: makeStandardImageMedia(assetRef.split(':')[1] ?? 'reference', { asset_ref: assetRef }),
    original_filename: filename,
    display_filename: filename,
  });
  registerMockLibraryAsset(item);
  return item;
}

async function pickDeviceImage(name = 'reference.jpg') {
  await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_device() }));
  await fireEvent.change(screen.getByLabelText(m.studio_cast_choose_device_image()), {
    target: { files: [new File(['image'], name, { type: 'image/jpeg' })] },
  });
}

describe('AddReferenceSheet', () => {
  it('chip inserts the localized label', async () => {
    setLocale('ru', { reload: false });
    const asset = registerLibraryAsset('upload:pick3', 'pick3.jpg');
    const member = makeCastMember({
      id: '00000000-0000-4000-8000-0000000003a1',
      references: [],
    });
    registerMockLibraryAsset(asset);
    mountSheet(member);
    await fireEvent.click(
      await screen.findByRole('button', {
        name: m.studio_cast_choose_image({ name: 'pick3.jpg' }),
      }),
    );
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_label_hair() }));
    expect((screen.getByLabelText(m.studio_cast_reference_label()) as HTMLInputElement).value).toBe(
      m.studio_cast_label_hair(),
    );
  });

  it('default label is localized', async () => {
    setLocale('ru', { reload: false });
    const asset = registerLibraryAsset('upload:pick3-default', 'pick3.jpg');
    const member = makeCastMember({
      id: '00000000-0000-4000-8000-0000000003a2',
      references: [],
    });
    registerMockLibraryAsset(asset);
    mountSheet(member);
    await fireEvent.click(
      await screen.findByRole('button', {
        name: m.studio_cast_choose_image({ name: 'pick3.jpg' }),
      }),
    );
    expect((screen.getByLabelText(m.studio_cast_reference_label()) as HTMLInputElement).value).toBe(
      m.studio_cast_label_face(),
    );
  });

  it('choosing a chip clears a stale label error', async () => {
    const member = makeCastMember({
      id: '00000000-0000-4000-8000-0000000003a3',
      references: [],
    });
    const asset = registerLibraryAsset('upload:pick3-stale', 'pick3.jpg');
    server.use(
      http.post(`${BASE}/v1/studio/cast/${member.id}/references`, () =>
        HttpResponse.json(
          { error: 'cast_label_taken', message: 'taken', status_code: 409 },
          { status: 409 },
        ),
      ),
    );
    registerMockLibraryAsset(asset);
    mountSheet(member);
    await fireEvent.click(
      await screen.findByRole('button', {
        name: m.studio_cast_choose_image({ name: 'pick3.jpg' }),
      }),
    );
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_add_reference() }));
    await screen.findByText(m.studio_cast_label_taken());
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_label_hair() }));
    expect(screen.queryByText(m.studio_cast_label_taken())).toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText(m.studio_cast_reference_label()));
  });

  it('suggestions are a labelled group', async () => {
    const asset = registerLibraryAsset('upload:pick3-group', 'pick3.jpg');
    const member = makeCastMember({
      id: '00000000-0000-4000-8000-0000000003a4',
      references: [],
    });
    registerMockLibraryAsset(asset);
    mountSheet(member);
    await fireEvent.click(
      await screen.findByRole('button', {
        name: m.studio_cast_choose_image({ name: 'pick3.jpg' }),
      }),
    );
    expect(screen.getByRole('group', { name: m.studio_cast_label_suggestions() })).toBeTruthy();
  });

  it('over-long label explains the disabled Add', async () => {
    const asset = registerLibraryAsset('upload:pick3-long', 'pick3.jpg');
    const member = makeCastMember({
      id: '00000000-0000-4000-8000-0000000003a5',
      references: [],
    });
    registerMockLibraryAsset(asset);
    mountSheet(member);
    await fireEvent.click(
      await screen.findByRole('button', {
        name: m.studio_cast_choose_image({ name: 'pick3.jpg' }),
      }),
    );
    const input = screen.getByLabelText(m.studio_cast_reference_label());
    await fireEvent.input(input, { target: { value: 'a'.repeat(41) } });
    const counter = screen.getByText('41 / 40');
    expect(counter.className).toContain('text-danger');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toContain(counter.id);
    expect(
      (screen.getByRole('button', { name: m.studio_cast_add_reference() }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it('adds a selected library image with its normalized label', async () => {
    const member = makeCastMember({ id: '00000000-0000-4000-8000-000000000071' });
    const asset = makeLibraryAssetItem({
      asset_ref: 'upload:cast_photo',
      source: 'upload',
      job_id: null,
      display_filename: 'portrait.jpg',
    });
    addMockCastMember(member);
    registerMockLibraryAsset(asset);
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    client.setQueryData(studioKeys.castMember(member.id), member);
    const onclose = vi.fn();
    render(QueryHarness, {
      props: {
        component: AddReferenceSheet as Component<object>,
        componentProps: { member, mode: { kind: 'add' }, onclose },
        client,
      },
    });

    await fireEvent.click(
      await screen.findByRole('button', {
        name: m.studio_cast_choose_image({ name: 'portrait.jpg' }),
      }),
    );
    const label = screen.getByLabelText(m.studio_cast_reference_label());
    await fireEvent.input(label, { target: { value: '  Front   view ' } });
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_add_reference() }));

    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(
      client.getQueryData<typeof member>(studioKeys.castMember(member.id))?.references,
    ).toHaveLength(1);
    expect(
      client
        .getQueryData<typeof member>(studioKeys.castMember(member.id))
        ?.references.find((reference) => reference.position === 0)?.label,
    ).toBe('Front view');
    client.clear();
  });

  it('replace shows asset errors', async () => {
    const asset = registerLibraryAsset('upload:replace-error', 'replace-error.jpg');
    const member = makeCastMember({
      id: '00000000-0000-4000-8000-000000000072',
      references: [makeCastReference({ id: 'reference-replace-error', asset: 'upload:old' })],
    });
    server.use(
      http.patch(`${BASE}/v1/studio/cast/${member.id}/references/reference-replace-error`, () =>
        HttpResponse.json(
          { error: 'asset_not_found', message: 'missing', status_code: 404 },
          { status: 404 },
        ),
      ),
    );
    const { client } = mountSheet(member, {
      kind: 'replace',
      reference: member.references.find((reference) => reference.id === 'reference-replace-error')!,
    });

    await fireEvent.click(
      await screen.findByRole('button', {
        name: m.studio_cast_choose_image({ name: asset.display_filename ?? '' }),
      }),
    );

    expect(await screen.findByText(m.studio_cast_asset_missing())).toBeTruthy();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    client.clear();
  });

  it('replace keeps label', async () => {
    const oldAsset = registerLibraryAsset('upload:replace-original');
    const nextAsset = registerLibraryAsset('upload:replace-next', 'replacement.jpg');
    const first = makeCastReference({
      id: 'reference-replace-keeps-label',
      label: 'Face',
      position: 1,
      asset: oldAsset.asset_ref,
    });
    const member = makeCastMember({
      id: '00000000-0000-4000-8000-000000000079',
      references: [makeCastReference({ id: 'reference-cover', position: 0 }), first],
    });
    let body: unknown;
    server.use(
      http.patch(
        `${BASE}/v1/studio/cast/${member.id}/references/${first.id}`,
        async ({ request }) => {
          body = await request.json();
          return HttpResponse.json({
            ...first,
            asset: nextAsset.asset_ref,
            media: nextAsset.media,
          });
        },
      ),
    );
    const { client, onclose } = mountSheet(member, { kind: 'replace', reference: first });

    await fireEvent.click(
      await screen.findByRole('button', {
        name: m.studio_cast_choose_image({ name: 'replacement.jpg' }),
      }),
    );

    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(body).toEqual({ asset: nextAsset.asset_ref });
    expect(
      client.getQueryData<typeof member>(studioKeys.castMember(member.id))?.references,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: first.id, label: 'Face', position: 1 }),
      ]),
    );
    client.clear();
  });

  it('resubmit reuses the upload with the new label', async () => {
    const existing = makeCastReference({ id: 'reference-existing-face', label: 'Face' });
    const member = makeCastMember({
      id: '00000000-0000-4000-8000-000000000073',
      references: [existing],
    });
    const fileAsset = registerLibraryAsset('upload:existing-face');
    registerMockLibraryAsset(fileAsset);
    let uploads = 0;
    server.use(
      http.post(`${BASE}/v1/storage/upload`, () => {
        uploads += 1;
        const asset = registerLibraryAsset(`upload:sheet-device-${uploads}`);
        return HttpResponse.json(
          {
            id: `sheet-device-${uploads}`,
            filename: 'reference.jpg',
            created_at: new Date().toISOString(),
            expires_at: new Date(Date.now() + 86_400_000).toISOString(),
            media: asset.media,
          },
          { status: 201 },
        );
      }),
    );
    const { client, onclose } = mountSheet(member);

    await pickDeviceImage();
    const label = screen.getByLabelText(m.studio_cast_reference_label());
    await fireEvent.input(label, { target: { value: 'Face' } });
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_add_reference() }));
    await screen.findByText(m.studio_cast_label_taken());
    await fireEvent.input(label, { target: { value: 'Hair' } });
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_add_reference() }));

    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(uploads).toBe(1);
    expect(
      client
        .getQueryData<typeof member>(studioKeys.castMember(member.id))
        ?.references.map((reference) => reference.label),
    ).toContain('Hair');
    client.clear();
  });

  it('device replace retry reuses the upload', async () => {
    const asset = registerLibraryAsset('upload:old-replace');
    const reference = makeCastReference({ id: 'reference-device-replace', asset: asset.asset_ref });
    const member = makeCastMember({
      id: '00000000-0000-4000-8000-000000000074',
      references: [reference],
    });
    let uploads = 0;
    let replacements = 0;
    server.use(
      http.post(`${BASE}/v1/storage/upload`, () => {
        uploads += 1;
        const uploaded = registerLibraryAsset('upload:device-replace-once');
        return HttpResponse.json(
          {
            id: 'device-replace-once',
            filename: 'replace.jpg',
            created_at: new Date().toISOString(),
            expires_at: new Date(Date.now() + 86_400_000).toISOString(),
            media: uploaded.media,
          },
          { status: 201 },
        );
      }),
      http.patch(`${BASE}/v1/studio/cast/${member.id}/references/${reference.id}`, () => {
        replacements += 1;
        if (replacements === 1)
          return HttpResponse.json(
            {
              error: 'asset_not_eligible',
              message: 'derivative',
              status_code: 422,
              detail: { reason: 'derivative' },
            },
            { status: 422 },
          );
        return HttpResponse.json({ ...reference, asset: 'upload:device-replace-once' });
      }),
    );
    const { client, onclose } = mountSheet(member, { kind: 'replace', reference });

    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_device() }));
    await fireEvent.change(screen.getByLabelText(m.studio_cast_choose_device_image()), {
      target: { files: [new File(['image'], 'replace.jpg', { type: 'image/jpeg' })] },
    });
    await screen.findByText(m.studio_cast_asset_derivative());
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_try_again() }));

    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(uploads).toBe(1);
    expect(replacements).toBe(2);
    client.clear();
  });

  it('asset error is announced once', async () => {
    const item = registerLibraryAsset('upload:sheet-refused', 'refused.jpg');
    const member = makeCastMember({ id: '00000000-0000-4000-8000-000000000075' });
    server.use(
      http.post(`${BASE}/v1/studio/cast/${member.id}/references`, () =>
        HttpResponse.json(
          {
            error: 'asset_not_eligible',
            message: 'derivative',
            status_code: 422,
            detail: { reason: 'derivative' },
          },
          { status: 422 },
        ),
      ),
    );
    const { client } = mountSheet(member);
    await fireEvent.click(
      await screen.findByRole('button', {
        name: m.studio_cast_choose_image({ name: item.display_filename ?? '' }),
      }),
    );
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_add_reference() }));

    expect(await screen.findByText(m.studio_cast_asset_derivative())).toBeTruthy();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    client.clear();
  });

  it('library refusal has no upload note', async () => {
    const item = registerLibraryAsset('upload:sheet-library-refused', 'refused.jpg');
    const member = makeCastMember({ id: '00000000-0000-4000-8000-000000000076' });
    server.use(
      http.post(`${BASE}/v1/studio/cast/${member.id}/references`, () =>
        HttpResponse.json(
          {
            error: 'asset_not_eligible',
            message: 'derivative',
            status_code: 422,
            detail: { reason: 'derivative' },
          },
          { status: 422 },
        ),
      ),
    );
    const { client } = mountSheet(member);
    await fireEvent.click(
      await screen.findByRole('button', {
        name: m.studio_cast_choose_image({ name: item.display_filename ?? '' }),
      }),
    );
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_add_reference() }));

    await screen.findByText(m.studio_cast_asset_derivative());
    expect(screen.queryByText(m.studio_cast_upload_kept_add())).toBeNull();
    expect(screen.queryByText(m.studio_cast_upload_kept())).toBeNull();
    client.clear();
  });

  it('back clears a failed attempt', async () => {
    const existing = makeCastReference({ id: 'reference-back-face', label: 'Face' });
    const member = makeCastMember({
      id: '00000000-0000-4000-8000-000000000077',
      references: [existing],
    });
    const item = registerLibraryAsset(existing.asset);
    registerMockLibraryAsset(item);
    const { client } = mountSheet(member);
    await pickDeviceImage();
    const label = screen.getByLabelText(m.studio_cast_reference_label());
    await fireEvent.input(label, { target: { value: 'Face' } });
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_add_reference() }));
    await screen.findByText(m.studio_cast_label_taken());
    await fireEvent.click(screen.getByRole('button', { name: m.common_back() }));

    expect(screen.queryByText(m.studio_cast_upload_kept_add())).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    client.clear();
  });

  it('inert while busy', async () => {
    const member = makeCastMember({ id: '00000000-0000-4000-8000-000000000078' });
    let releaseUpload!: (response: Response) => void;
    const uploadResponse = new Promise<Response>((resolve) => {
      releaseUpload = resolve;
    });
    server.use(http.post(`${BASE}/v1/storage/upload`, () => uploadResponse));
    const { client, onclose } = mountSheet(member);
    await pickDeviceImage();
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_add_reference() }));
    await waitFor(() =>
      expect(
        (screen.getByRole('button', { name: m.common_cancel() }) as HTMLButtonElement).disabled,
      ).toBe(true),
    );
    const dialog = screen.getByRole('dialog', { name: m.studio_cast_add_reference() });
    await fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onclose).not.toHaveBeenCalled();
    expect(
      (screen.getByRole('button', { name: m.common_back() }) as HTMLButtonElement).disabled,
    ).toBe(true);

    const uploaded = registerLibraryAsset('upload:busy-test');
    releaseUpload(
      new Response(
        JSON.stringify({
          id: 'busy-test',
          filename: 'busy.jpg',
          created_at: new Date().toISOString(),
          expires_at: new Date(Date.now() + 86_400_000).toISOString(),
          media: uploaded.media,
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    client.clear();
  });

  it('tabs and Choose are inert while a library replacement is pending', async () => {
    const previous = registerLibraryAsset('upload:busy-library-old');
    const item = registerLibraryAsset('upload:busy-library-next', 'busy-next.jpg');
    const reference = makeCastReference({
      id: 'reference-busy-library',
      asset: previous.asset_ref,
    });
    const member = makeCastMember({
      id: '00000000-0000-4000-8000-000000000080',
      references: [reference],
    });
    let releasePatch!: (response: Response) => void;
    const pendingPatch = new Promise<Response>((resolve) => {
      releasePatch = resolve;
    });
    server.use(
      http.patch(
        `${BASE}/v1/studio/cast/${member.id}/references/${reference.id}`,
        () => pendingPatch,
      ),
    );
    const { client, onclose } = mountSheet(member, { kind: 'replace', reference });
    const choose = await screen.findByRole('button', {
      name: m.studio_cast_choose_image({ name: item.display_filename ?? '' }),
    });
    await fireEvent.click(choose);
    await waitFor(() => expect((choose as HTMLButtonElement).disabled).toBe(true));

    const dialog = screen.getByRole('dialog', { name: m.studio_cast_reference_replace() });
    await fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onclose).not.toHaveBeenCalled();
    expect(
      (screen.getByRole('button', { name: m.studio_cast_library() }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: m.studio_cast_device() }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      screen
        .getAllByRole('button', { name: m.common_cancel() })
        .every((button) => (button as HTMLButtonElement).disabled),
    ).toBe(true);

    releasePatch(
      new Response(JSON.stringify({ ...reference, asset: item.asset_ref, media: item.media }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    client.clear();
  });

  it.each(['success', 'failure'] as const)('late result only toasts (%s)', async (result) => {
    const item = registerLibraryAsset(`upload:late-${result}`, 'late.jpg');
    const member = makeCastMember({
      id: `00000000-0000-4000-8000-00000000007${result === 'success' ? '9' : '8'}`,
    });
    let releaseAttach!: (response: Response) => void;
    const attachResponse = new Promise<Response>((resolve) => {
      releaseAttach = resolve;
    });
    server.use(http.post(`${BASE}/v1/studio/cast/${member.id}/references`, () => attachResponse));
    const toast = vi.spyOn(toastStore, 'addToast');
    const first = mountSheet(member);
    await fireEvent.click(
      await screen.findByRole('button', {
        name: m.studio_cast_choose_image({ name: item.display_filename ?? '' }),
      }),
    );
    await fireEvent.click(screen.getByRole('button', { name: m.studio_cast_add_reference() }));
    await waitFor(() => expect(releaseAttach).toBeTypeOf('function'));
    first.unmount();
    const second = mountSheet(member);

    const response =
      result === 'success'
        ? new Response(JSON.stringify(makeCastReference({ id: `late-${result}` })), {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          })
        : new Response(
            JSON.stringify({ error: 'asset_not_found', message: 'missing', status_code: 404 }),
            { status: 404, headers: { 'Content-Type': 'application/json' } },
          );
    releaseAttach(response);
    await waitFor(() => expect(toast).toHaveBeenCalledOnce());

    expect(first.onclose).not.toHaveBeenCalled();
    expect(second.onclose).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
    first.client.clear();
    second.client.clear();
  });
});
