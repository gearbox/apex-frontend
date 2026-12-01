import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import ConfirmDialog from './ConfirmDialog.svelte';

describe('ConfirmDialog', () => {
  it('focuses Cancel, handles Escape, and returns focus to the opener', async () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const cancel = vi.fn();
    const view = render(ConfirmDialog, {
      title: 'Disconnect?',
      message: 'Confirm',
      confirmLabel: 'Disconnect',
      onconfirm: vi.fn(),
      oncancel: cancel,
    });
    const button = screen.getByRole('button', { name: 'Cancel' });
    await waitFor(() => expect(document.activeElement).toBe(button));
    await fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(cancel).toHaveBeenCalledOnce();
    view.unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
  it('does not dismiss while pending', async () => {
    const cancel = vi.fn();
    render(ConfirmDialog, {
      title: 'Disconnect?',
      confirmLabel: 'Disconnect',
      isPending: true,
      onconfirm: vi.fn(),
      oncancel: cancel,
    });
    await fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(cancel).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});
