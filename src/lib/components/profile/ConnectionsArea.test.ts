import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { cleanup, render, screen, waitFor } from '@testing-library/svelte';
import type { Component } from 'svelte';
import QueryHarness from '../../../tests/QueryHarness.svelte';
import { resetMcpMockStore, setMcpMockState } from '../../../mocks/handlers/mcp';
import { resetSunoMockStore, setSunoMockState } from '../../../mocks/handlers/integrations';
import { makeSunoConnection } from '../../../mocks/factories/studio';
import { setStudioCapabilityForTest } from '$lib/product/capabilities';
import { ROUTES } from '$lib/utils/routes';
import ConnectionsArea from './ConnectionsArea.svelte';

function mountArea() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(QueryHarness, {
    props: { component: ConnectionsArea as Component<object>, componentProps: {}, client },
  });
  return client;
}

beforeEach(() => {
  resetMcpMockStore();
  resetSunoMockStore();
  setStudioCapabilityForTest('unavailable');
});
afterEach(() => {
  cleanup();
  resetMcpMockStore();
  resetSunoMockStore();
  setStudioCapabilityForTest('unknown');
});

describe('Profile Connections area', () => {
  it('C17 labels both connection directions and links Suno Manage to integrations', async () => {
    setStudioCapabilityForTest('available');
    setSunoMockState(makeSunoConnection({ connected: true, status: 'active' }), true);
    mountArea();
    expect(await screen.findByText("Services you've connected")).toBeTruthy();
    expect(screen.getByText('Apps with access to your account')).toBeTruthy();
    expect(await screen.findByText('Connected')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Manage' }).getAttribute('href')).toBe(
      ROUTES.studioIntegrations,
    );
  });

  it('C17 hides the services group when Studio is unavailable but keeps MCP apps', async () => {
    mountArea();
    expect(await screen.findByText('Apps with access to your account')).toBeTruthy();
    expect(screen.queryByText("Services you've connected")).toBeNull();
  });

  it('C12 and C17 hide the whole area when MCP is off and Studio is unavailable', async () => {
    setMcpMockState({ available: false });
    mountArea();
    await waitFor(() => expect(screen.queryByText('Connections')).toBeNull());
    expect(screen.queryByText('Apps with access to your account')).toBeNull();
  });
});
