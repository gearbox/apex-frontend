import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import * as m from '$paraglide/messages';
import EntityNameDialog from './EntityNameDialog.svelte';

afterEach(cleanup);

function renderDialog(props: Record<string, unknown> = {}) {
  return render(EntityNameDialog, {
    props: {
      title: 'Rename item',
      inputLabel: 'Name',
      inputId: 'entity-name',
      value: 'Name',
      maxLength: 60,
      cancelLabel: m.common_cancel(),
      submitLabel: m.common_save(),
      onsubmit: vi.fn(),
      oncancel: vi.fn(),
      ...props,
    },
  });
}

describe('EntityNameDialog', () => {
  it('renders an error with aria wiring', () => {
    renderDialog({ error: 'Square brackets are not allowed.' });

    const input = screen.getByLabelText('Name');
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('Square brackets are not allowed.');
    expect(alert.id).toBe('entity-name-error');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('entity-name-error');
  });

  it('submitDisabled disables save', () => {
    renderDialog({ submitDisabled: true });

    expect(
      (screen.getByRole('button', { name: m.common_save() }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('no error prop renders no alert', () => {
    renderDialog();

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByLabelText('Name').getAttribute('aria-invalid')).toBeNull();
  });

  it('Escape cancels unless pending', async () => {
    const oncancel = vi.fn();
    const view = renderDialog({ oncancel });
    const dialog = screen.getByRole('dialog');
    await fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(oncancel).toHaveBeenCalledOnce();
    view.unmount();

    const pendingCancel = vi.fn();
    renderDialog({ isPending: true, oncancel: pendingCancel });
    await fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(pendingCancel).not.toHaveBeenCalled();
  });

  it('Tab wraps within the dialog', async () => {
    renderDialog();
    const input = screen.getByLabelText('Name');
    const cancel = screen.getByRole('button', { name: m.common_cancel() });
    const save = screen.getByRole('button', { name: m.common_save() });
    const dialog = screen.getByRole('dialog');

    await waitFor(() => expect(document.activeElement).toBe(input));
    input.focus();
    await fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(save);
    await fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(input);
    cancel.focus();
    await fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(cancel);
  });

  it('focus returns to the opener', async () => {
    const opener = document.createElement('button');
    opener.textContent = 'Open rename';
    document.body.append(opener);
    opener.focus();
    const view = renderDialog();
    await screen.findByLabelText('Name');
    expect(document.activeElement).toBe(screen.getByLabelText('Name'));
    view.unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});
