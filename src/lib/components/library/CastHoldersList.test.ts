import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import { makeCastMember, makeCastReference } from '../../../mocks/factories/studio';
import { addMockCastMember } from '../../../mocks/fixtures/studioCast';
import { MOCK_BASE_URL as BASE } from '../../../mocks/config';
import { server } from '../../../mocks/server';
import QueryHarness from '../../../tests/QueryHarness.svelte';
import * as m from '$paraglide/messages';
import CastHoldersList from './CastHoldersList.svelte';

afterEach(cleanup);

function mount(assetRef: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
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
});
