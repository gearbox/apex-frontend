import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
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
});
