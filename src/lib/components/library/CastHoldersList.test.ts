import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import {
  makeCastMember,
  makeCastMemberSummary,
  makeCastReference,
} from '../../../mocks/factories/studio';
import { addMockCastMember } from '../../../mocks/fixtures/studioCast';
import { MOCK_BASE_URL as BASE } from '../../../mocks/config';
import { server } from '../../../mocks/server';
import QueryHarness from '../../../tests/QueryHarness.svelte';
import * as m from '$paraglide/messages';
import { castHoldingQueryOptions } from '$lib/queries/studioCast';
import CastHoldersList from './CastHoldersList.svelte';

afterEach(cleanup);

function mount(assetRef: string, initialItems?: ReturnType<typeof makeCastMemberSummary>[]) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  if (initialItems) {
    client.setQueryData(castHoldingQueryOptions(assetRef).queryKey, {
      items: initialItems,
      limit: 50,
      has_more: false,
      next_cursor: null,
    });
  }
  const view = render(QueryHarness, {
    props: {
      component: CastHoldersList as Component<object>,
      componentProps: { assetRef },
      client,
    },
  });
  return { ...view, client };
}

describe('CastHoldersList', () => {
  it('lists cast holders as links and renders nothing for an empty result', async () => {
    const member = makeCastMember({
      id: '00000000-0000-4000-8000-000000000811',
      name: 'Mira Vale',
      references: [makeCastReference({ id: 'held-reference', asset: 'upload:held-list' })],
    });
    addMockCastMember(member);
    const first = mount('upload:held-list');
    expect(await screen.findByRole('heading', { name: m.studio_cast_used_by() })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Mira Vale' }).getAttribute('href')).toBe(
      '/app/cast/00000000-0000-4000-8000-000000000811',
    );
    first.unmount();
    first.client.clear();

    const empty = mount('upload:no-cast-holders');
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(screen.queryByRole('heading', { name: m.studio_cast_used_by() })).toBeNull();
    empty.client.clear();
  });

  it('shows Retry when the holder request fails', async () => {
    let requests = 0;
    server.use(
      http.get(`${BASE}/v1/studio/cast`, () => {
        requests += 1;
        return HttpResponse.json(
          { error: 'service_unavailable', message: 'Try again.', status_code: 503 },
          { status: 503 },
        );
      }),
    );
    const view = mount('upload:holder-error');
    expect(await screen.findByText(m.studio_cast_holders_load_error())).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: m.common_retry() }));
    await waitFor(() => expect(requests).toBe(2));
    expect(await screen.findByText(m.studio_cast_holders_load_error())).toBeTruthy();
    view.client.clear();
  });

  it('shows Retry when a refetch fails over an empty list', async () => {
    const assetRef = 'upload:holder-empty-refetch';
    const member = makeCastMemberSummary({
      id: '00000000-0000-4000-8000-000000000812',
      name: 'Mira Vale',
    });
    let requests = 0;
    server.use(
      http.get(`${BASE}/v1/studio/cast`, () => {
        requests += 1;
        if (requests === 1)
          return HttpResponse.json(
            { error: 'service_unavailable', message: 'Try again.', status_code: 503 },
            { status: 503 },
          );
        return HttpResponse.json({
          items: [member],
          limit: 50,
          has_more: false,
          next_cursor: null,
        });
      }),
    );
    const view = mount(assetRef, []);

    await view.client.refetchQueries({
      queryKey: castHoldingQueryOptions(assetRef).queryKey,
      exact: true,
    });
    expect(await screen.findByText(m.studio_cast_holders_load_error())).toBeTruthy();
    expect(screen.getByRole('button', { name: m.common_retry() })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: m.studio_cast_used_by() })).toBeNull();

    await fireEvent.click(screen.getByRole('button', { name: m.common_retry() }));
    expect(await screen.findByRole('link', { name: 'Mira Vale' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(m.studio_cast_holders_load_error())).toBeNull());
    expect(requests).toBe(2);
    view.unmount();
    view.client.clear();
  });

  it('keeps the list while a refetch fails', async () => {
    const assetRef = 'upload:holder-list-refetch';
    const member = makeCastMemberSummary({
      id: '00000000-0000-4000-8000-000000000813',
      name: 'Mira Vale',
    });
    server.use(
      http.get(`${BASE}/v1/studio/cast`, () =>
        HttpResponse.json(
          { error: 'service_unavailable', message: 'Try again.', status_code: 503 },
          { status: 503 },
        ),
      ),
    );
    const view = mount(assetRef, [member]);

    await view.client.refetchQueries({
      queryKey: castHoldingQueryOptions(assetRef).queryKey,
      exact: true,
    });
    expect(await screen.findByRole('link', { name: 'Mira Vale' })).toBeTruthy();
    expect(await screen.findByText(m.studio_cast_holders_load_error())).toBeTruthy();
    expect(screen.getByRole('button', { name: m.common_retry() })).toBeTruthy();
    view.unmount();
    view.client.clear();
  });
});
