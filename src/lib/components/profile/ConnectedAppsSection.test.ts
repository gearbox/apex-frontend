import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';
import { server } from '../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../mocks/config';
import QueryHarness from '../../../tests/QueryHarness.svelte';
import type { Component } from 'svelte';
import { mcpServerUrl } from '$lib/integrations/mcpConnect';
import { resetMcpMockStore, setMcpMockState } from '../../../mocks/handlers/mcp';
import { get } from 'svelte/store';
import { toasts, clearToasts } from '$lib/stores/toasts';
import ConnectedAppsSection from './ConnectedAppsSection.svelte';

function mountSection() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(QueryHarness, {
    props: { component: ConnectedAppsSection as Component<object>, componentProps: {}, client },
  });
  return client;
}

beforeEach(() => {
  resetMcpMockStore();
  clearToasts();
});
afterEach(() => {
  cleanup();
  resetMcpMockStore();
  clearToasts();
  vi.restoreAllMocks();
});

describe('Connected apps profile group', () => {
  it('C13 shows identity, redirect, connected date, last used and disconnect actions', async () => {
    mountSection();
    expect(await screen.findByText('Claude')).toBeTruthy();
    expect(screen.getByText('Claude Code')).toBeTruthy();
    expect(screen.getByText('You will be sent to claude.ai')).toBeTruthy();
    expect(screen.getByText('An app on this computer')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Disconnect' })).toHaveLength(2);
    expect(screen.getAllByText(/Connected /)).toHaveLength(2);
    expect(screen.getAllByText(/Last used /)).toHaveLength(2);
  });

  it('C13 shows an exact MCP URL with a copy action for an empty list', async () => {
    setMcpMockState({ connections: [] });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    mountSection();
    await screen.findByText('No apps are connected.');
    const address = screen.getByLabelText('MCP server address') as HTMLInputElement;
    expect(address.value).toBe(mcpServerUrl());
    const copyButton = screen.getByRole('button', { name: 'Copy' });
    await fireEvent.click(copyButton);
    expect(writeText).toHaveBeenCalledWith(mcpServerUrl());
    expect((await screen.findByRole('status')).textContent).toContain('Copied');
    expect(copyButton.textContent).toContain('Copied');
    expect(
      screen.getByText('Add this address as a custom connector in Claude or another MCP app.'),
    ).toBeTruthy();
  });

  it('announces manual copying when clipboard access fails', async () => {
    setMcpMockState({ connections: [] });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('clipboard unavailable')) },
    });
    mountSection();
    await screen.findByText('No apps are connected.');
    const address = screen.getByLabelText('MCP server address') as HTMLInputElement;
    await fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect((await screen.findByRole('status')).textContent).toContain(
      'Address selected. Copy it with your keyboard or menu.',
    );
    expect(
      screen.getByText('Address selected. Copy it with your keyboard or menu.', {
        selector: '[data-copy-failure]',
      }),
    ).toBeTruthy();
    expect(screen.queryByText('Copied')).toBeNull();
    expect(document.activeElement).toBe(address);
  });

  it('C13 closes the disconnect dialog on Cancel or Escape without sending DELETE', async () => {
    let deletes = 0;
    server.use(
      http.delete(`${BASE}/v1/mcp/connections/:grantId`, () => {
        deletes += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    mountSection();
    const disconnectButtons = await screen.findAllByRole('button', { name: 'Disconnect' });
    const originalButton = disconnectButtons[0];
    originalButton.focus();
    await fireEvent.click(originalButton);
    const disconnectDialog = screen.getByRole('dialog', { name: 'Disconnect Claude?' });
    expect(
      within(disconnectDialog).getByText('This app will lose access to your account.'),
    ).toBeTruthy();
    await waitFor(() =>
      expect(within(disconnectDialog).getByRole('button', { name: 'Cancel' })).toBe(
        document.activeElement,
      ),
    );
    await fireEvent.click(within(disconnectDialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(originalButton);

    const escapeTrigger = screen.getAllByRole('button', { name: 'Disconnect' })[0];
    escapeTrigger.focus();
    await fireEvent.click(escapeTrigger);
    const escapeDialog = screen.getByRole('dialog');
    escapeDialog.dispatchEvent(new Event('cancel', { bubbles: true, cancelable: true }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(deletes).toBe(0);
  });

  it('C13 treats disconnect 404 as already gone and uses a generic success toast', async () => {
    setMcpMockState({ disconnectStatus: 404 });
    mountSection();
    await screen.findByText('Claude');
    await fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect' })[0]);
    const dialog = screen.getByRole('dialog');
    await fireEvent.click(dialog.querySelector('button.bg-danger') as HTMLButtonElement);
    await waitFor(() =>
      expect(get(toasts).some((toast) => toast.message === 'App disconnected')).toBe(true),
    );
    expect(get(toasts).some((toast) => toast.message.includes('Claude'))).toBe(false);
  });

  it('C13 restores the row after another disconnect error', async () => {
    server.use(
      http.delete(`${BASE}/v1/mcp/connections/:grantId`, () =>
        HttpResponse.json(
          { error: 'internal_error', message: 'failed', status_code: 500 },
          { status: 500 },
        ),
      ),
    );
    mountSection();
    await screen.findByText('Claude');
    await fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect' })[0]);
    const dialog = screen.getByRole('dialog');
    await fireEvent.click(dialog.querySelector('button.bg-danger') as HTMLButtonElement);
    await waitFor(() => expect(screen.getByText('Claude')).toBeTruthy());
    await waitFor(() => expect(get(toasts).some((toast) => toast.type === 'error')).toBe(true));
  });

  it('keeps existing rows visible with a non-blocking background refetch error and retry', async () => {
    const client = mountSection();
    await screen.findByText('Claude');
    server.use(
      http.get(`${BASE}/v1/mcp/connections`, () =>
        HttpResponse.json(
          { error: 'internal_error', message: 'failed', status_code: 503 },
          { status: 503 },
        ),
      ),
    );
    await client.invalidateQueries({ queryKey: ['mcp', 'connections'] });
    await screen.findByRole('alert');
    expect(screen.getByText('Claude')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});
