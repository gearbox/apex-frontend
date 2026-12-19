import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { makeLibraryAssetItem } from '../../../../mocks/factories/library';
import { makeCastMember } from '../../../../mocks/factories/studio';
import { registerMockLibraryAsset } from '../../../../mocks/fixtures/libraryAssets';
import { addMockCastMember } from '../../../../mocks/fixtures/studioCast';
import { studioKeys } from '$lib/queries/studio';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import type { Component } from 'svelte';
import * as m from '$paraglide/messages';
import AddReferenceSheet from './AddReferenceSheet.svelte';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AddReferenceSheet', () => {
  it('adds a selected library image with its normalized label', async () => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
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
      client.getQueryData<typeof member>(studioKeys.castMember(member.id))?.references[0]?.label,
    ).toBe('Front view');
    client.clear();
  });
});
