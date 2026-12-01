import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import ConfirmDialog from './ConfirmDialog.svelte';

afterEach(cleanup);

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

  it('uses a unique accessible title id for each instance', () => {
    const props = {
      confirmLabel: 'Confirm',
      onconfirm: vi.fn(),
      oncancel: vi.fn(),
    };
    render(ConfirmDialog, { props: { ...props, title: 'First confirmation' } });
    render(ConfirmDialog, { props: { ...props, title: 'Second confirmation' } });

    const first = screen.getByRole('dialog', { name: 'First confirmation' });
    const second = screen.getByRole('dialog', { name: 'Second confirmation' });
    const firstTitleId = first.getAttribute('aria-labelledby');
    const secondTitleId = second.getAttribute('aria-labelledby');
    expect(firstTitleId).toBeTruthy();
    expect(secondTitleId).toBeTruthy();
    expect(firstTitleId).not.toBe(secondTitleId);
    expect(document.getElementById(firstTitleId!)?.textContent).toBe('First confirmation');
    expect(document.getElementById(secondTitleId!)?.textContent).toBe('Second confirmation');
  });
});
