import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { mcpServerUrl } from '$lib/integrations/mcpConnect';
import McpServerAddress from './McpServerAddress.svelte';

beforeEach(() => {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('McpServerAddress', () => {
  it('copies the configured MCP address', async () => {
    render(McpServerAddress, { props: { heading: 'Connect an app' } });
    const address = screen.getByLabelText('MCP server address') as HTMLInputElement;
    const copyButton = screen.getByRole('button', { name: 'Copy' });

    expect(screen.getByText('Connect an app')).toBeTruthy();
    expect(address.value).toBe(mcpServerUrl());
    await fireEvent.click(copyButton);

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(mcpServerUrl());
    expect((await screen.findByRole('status')).textContent).toContain('Copied');
  });

  it('selects the address and shows manual-copy instructions when copying fails', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('clipboard unavailable')) },
    });
    render(McpServerAddress, { props: { heading: 'Connect another app' } });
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
    expect(document.activeElement).toBe(address);
    expect(address.selectionStart).toBe(0);
    expect(address.selectionEnd).toBe(address.value.length);
  });
});
