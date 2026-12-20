import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import CastMemberForm from './CastMemberForm.svelte';
import * as m from '$paraglide/messages';

afterEach(cleanup);

describe('CastMemberForm', () => {
  it('untouched empty form shows no alert', () => {
    render(CastMemberForm, {
      props: {
        value: { name: '', appearance: '', description: '' },
        onsubmit: vi.fn(),
      },
    });
    const name = screen.getByLabelText(m.studio_cast_name_label());
    expect(screen.queryByText(m.studio_cast_name_required())).toBeNull();
    expect(name.getAttribute('aria-invalid')).not.toBe('true');
  });

  it('clearing the name shows required after blur', async () => {
    const onsubmit = vi.fn();
    render(CastMemberForm, {
      props: {
        value: { name: '', appearance: '', description: '' },
        onsubmit,
      },
    });
    const name = screen.getByLabelText(m.studio_cast_name_label());
    await fireEvent.blur(name);
    expect(screen.getByRole('alert').textContent).toContain(m.studio_cast_name_required());
    expect(name.getAttribute('aria-invalid')).toBe('true');
  });

  it('submits normalized fields and blocks an empty name', async () => {
    const onsubmit = vi.fn();
    render(CastMemberForm, {
      props: {
        value: {
          name: '  Mira   Vale ',
          appearance: '  tall   woman ',
          description: '  remembers\n every room  ',
        },
        onsubmit,
      },
    });
    await fireEvent.click(screen.getByRole('button', { name: m.common_save() }));
    expect(onsubmit).toHaveBeenCalledWith({
      name: 'Mira Vale',
      appearance: 'tall woman',
      description: 'remembers\n every room',
    });
  });

  it('associates server field errors with their controls', () => {
    render(CastMemberForm, {
      props: {
        value: { name: 'Mira', appearance: '', description: '' },
        serverFields: { name: 'Name is already used.' },
        serverMessage: 'Limit reached.',
        onsubmit: vi.fn(),
      },
    });
    expect(
      screen.getByLabelText(m.studio_cast_name_label()).getAttribute('aria-describedby'),
    ).toContain('cast-member-name-issue-0');
    expect(screen.getByText('Limit reached.')).toBeTruthy();
  });

  it('locked makes fields read-only and the form busy', () => {
    render(CastMemberForm, {
      props: {
        value: { name: 'Mira', appearance: 'Tall', description: 'Remembers every room.' },
        locked: true,
        onsubmit: vi.fn(),
      },
    });

    expect(
      screen.getByLabelText(m.studio_cast_name_label()).getAttribute('readonly'),
    ).not.toBeNull();
    expect(
      screen.getByLabelText(m.studio_cast_appearance_label()).getAttribute('readonly'),
    ).not.toBeNull();
    expect(
      screen.getByLabelText(m.studio_cast_description_label()).getAttribute('readonly'),
    ).not.toBeNull();
    expect(document.querySelector('form')?.getAttribute('aria-busy')).toBe('true');
    expect(
      (screen.getByRole('button', { name: m.common_save() }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});
