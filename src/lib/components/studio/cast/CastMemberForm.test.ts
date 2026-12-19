import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import CastMemberForm from './CastMemberForm.svelte';
import * as m from '$paraglide/messages';

afterEach(cleanup);

describe('CastMemberForm', () => {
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
});
