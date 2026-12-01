import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { Component } from 'svelte';
import QueryHarness from '../../../../../../tests/QueryHarness.svelte';
import { setSunoMockState } from '../../../../../../mocks/handlers/integrations';
import { sunoKeys } from '$lib/queries/sunoLink';
import IntegrationsPage from './+page.svelte';

afterEach(cleanup);
describe('Connected services', () => {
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
});
