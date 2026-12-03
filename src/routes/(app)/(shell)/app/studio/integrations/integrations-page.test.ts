import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import QueryHarness from '../../../../../../tests/QueryHarness.svelte';
import {
  resetSunoMockStore,
  setSunoAccountMissing,
  setSunoMockState,
} from '../../../../../../mocks/handlers/integrations';
import { makeSunoConnection } from '../../../../../../mocks/factories/studio';
import { MOCK_BASE_URL as BASE } from '../../../../../../mocks/config';
import { server } from '../../../../../../mocks/server';
import { sunoKeys } from '$lib/queries/sunoLink';
import IntegrationsPage from './+page.svelte';

afterEach(() => {
  cleanup();
  resetSunoMockStore();
});
describe('Connected services', () => {
  it('hides the generation row when the account endpoint reports feature off', async () => {
    setSunoMockState(makeSunoConnection({ connected: true, status: 'active' }));
    setSunoAccountMissing();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(QueryHarness, {
      props: { component: IntegrationsPage as Component<object>, componentProps: {}, client },
    });
    await screen.findByRole('button', { name: 'Disconnect' });
    expect(screen.queryByText('Generating songs')).toBeNull();
    client.clear();
  });

  it('confirms disconnect, clears songs, and shows not connected', async () => {
    setSunoMockState({
      connected: true,
      status: 'active',
      scopes: null,
      connected_at: '2026-11-01T00:00:00Z',
      can_generate: false,
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(sunoKeys.songs(), { pages: [] });
    render(QueryHarness, {
      props: { component: IntegrationsPage as Component<object>, componentProps: {}, client },
    });
    await fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Disconnect Suno?');
    await fireEvent.click(dialog.querySelectorAll('button')[1]);
    await screen.findByText('Not connected');
    await waitFor(() => expect(client.getQueryData(sunoKeys.songs())).toBeUndefined());
    client.clear();
  });

  it('shows disconnect failures inside the open confirmation', async () => {
    setSunoMockState({
      connected: true,
      status: 'active',
      scopes: null,
      connected_at: '2026-11-01T00:00:00Z',
      can_generate: false,
    });
    server.use(
      http.delete(`${BASE}/v1/integrations/suno`, () =>
        HttpResponse.json(
          { error: 'suno_unavailable', message: 'Unavailable', status_code: 503 },
          { status: 503 },
        ),
      ),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(QueryHarness, {
      props: { component: IntegrationsPage as Component<object>, componentProps: {}, client },
    });

    await fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }));
    const dialog = await screen.findByRole('dialog');
    await fireEvent.click(within(dialog).getByRole('button', { name: 'Disconnect' }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toContain("Suno can't be reached right now.");
    expect(screen.getByRole('dialog')).toBe(dialog);
    await fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    client.clear();
  });
});
