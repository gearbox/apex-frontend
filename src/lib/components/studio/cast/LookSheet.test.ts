import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import {
  makeCastMember,
  makeCastReference,
  makeCastLook,
} from '../../../../mocks/factories/studio';
import * as m from '$paraglide/messages';
import LookSheet, { type LookSheetMode } from './LookSheet.svelte';

afterEach(cleanup);

const refs = [
  makeCastReference({ id: 'look-a', position: 0, label: 'Face' }),
  makeCastReference({ id: 'look-b', position: 1, label: 'Profile' }),
];

function mount({
  mode = { kind: 'create' },
  member = makeCastMember({ references: refs }),
  isPending = false,
  onclose = vi.fn<() => void>(),
  onsave = vi.fn<(value: { name: string; referenceIds: string[] }) => void>(),
}: {
  mode?: LookSheetMode;
  member?: ReturnType<typeof makeCastMember>;
  isPending?: boolean;
  onclose?: Mock<() => void>;
  onsave?: Mock<(value: { name: string; referenceIds: string[] }) => void>;
} = {}) {
  const view = render(LookSheet, {
    props: {
      member,
      memberGone: false,
      mode,
      isPending,
      serverFields: {},
      serverMessage: '',
      onclose,
      onsave,
    },
  });
  return { ...view, onclose, onsave };
}

describe('LookSheet', () => {
  it('creates a normalized look snapshot from the checked references', async () => {
    const { onsave } = mount();
    await fireEvent.input(screen.getByLabelText(m.studio_cast_look_name()), {
      target: { value: '  Stage   era  ' },
    });
    await fireEvent.click(screen.getByLabelText('Face'));
    await fireEvent.click(screen.getByLabelText('Profile'));
    await fireEvent.click(screen.getByRole('button', { name: m.common_save() }));
    expect(onsave).toHaveBeenCalledWith({ name: 'Stage era', referenceIds: ['look-a', 'look-b'] });
  });

  it('explains a disabled save for an empty name, an overlong name, and no references', async () => {
    mount();
    const save = screen.getByRole('button', { name: m.common_save() }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(screen.getByText(m.studio_cast_look_name_required())).toBeTruthy();
    expect(screen.getByText(m.studio_cast_look_select_reference())).toBeTruthy();

    await fireEvent.input(screen.getByLabelText(m.studio_cast_look_name()), {
      target: { value: 'x'.repeat(61) },
    });
    await fireEvent.click(screen.getByLabelText('Face'));
    expect(save.disabled).toBe(true);
    expect(screen.getByText(m.studio_cast_look_name_too_long())).toBeTruthy();
    expect(screen.getByText(m.studio_cast_look_name_count({ count: '61' }))).toBeTruthy();

    await fireEvent.input(screen.getByLabelText(m.studio_cast_look_name()), {
      target: { value: 'Stage' },
    });
    await fireEvent.click(screen.getByLabelText('Face'));
    expect(save.disabled).toBe(true);
    expect(screen.getByText(m.studio_cast_look_select_reference())).toBeTruthy();
  });

  it('drops a selected reference removed while the sheet is open', async () => {
    const look = makeCastLook({
      id: 'edit-look',
      name: 'Stage',
      reference_ids: ['look-a', 'look-b'],
    });
    const view = mount({ mode: { kind: 'edit', look } });
    expect((screen.getByLabelText('Face') as HTMLInputElement).checked).toBe(true);
    await view.rerender({
      member: makeCastMember({
        references: [refs[1]!],
        looks: [{ ...look, reference_ids: ['look-b'] }],
      }),
      mode: { kind: 'edit', look },
      isPending: false,
      serverFields: {},
      serverMessage: '',
      onclose: view.onclose,
      onsave: view.onsave,
    });
    expect(screen.queryByLabelText('Face')).toBeNull();
    expect(screen.getByText(m.studio_cast_look_reference_removed())).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: m.common_save() }));
    expect(view.onsave).toHaveBeenCalledWith({ name: 'Stage', referenceIds: ['look-b'] });
  });

  it('notes a look changed elsewhere', async () => {
    const look = makeCastLook({
      id: 'changed-look',
      name: 'Stage',
      reference_ids: ['look-a', 'look-b'],
    });
    const member = makeCastMember({ references: refs, looks: [look] });
    const view = mount({ member, mode: { kind: 'edit', look } });
    const rerenderMember = async (updatedLook: ReturnType<typeof makeCastLook>) => {
      await view.rerender({
        member: { ...member, looks: [updatedLook] },
        memberGone: false,
        mode: { kind: 'edit', look },
        isPending: false,
        serverFields: {},
        serverMessage: '',
        onclose: view.onclose,
        onsave: view.onsave,
      });
    };

    await rerenderMember({ ...look, name: 'Tour' });
    expect(screen.getByRole('status').textContent).toContain(
      m.studio_cast_look_changed_elsewhere(),
    );
    expect(
      (screen.getByRole('button', { name: m.common_save() }) as HTMLButtonElement).disabled,
    ).toBe(false);

    await rerenderMember({ ...look, reference_ids: ['look-b', 'look-a'] });
    expect(screen.queryByText(m.studio_cast_look_changed_elsewhere())).toBeNull();
  });

  it('locks the sheet when the look is deleted elsewhere', async () => {
    const look = makeCastLook({
      id: 'deleted-look',
      name: 'Stage',
      reference_ids: ['look-a'],
    });
    const member = makeCastMember({ references: refs, looks: [look] });
    const view = mount({ member, mode: { kind: 'edit', look } });
    await fireEvent.input(screen.getByLabelText(m.studio_cast_look_name()), {
      target: { value: 'Tour' },
    });

    await view.rerender({
      member: { ...member, looks: [] },
      memberGone: false,
      mode: { kind: 'edit', look },
      isPending: false,
      serverFields: {},
      serverMessage: '',
      onclose: view.onclose,
      onsave: view.onsave,
    });

    expect(screen.getByRole('alert').textContent).toContain(m.studio_cast_look_deleted_elsewhere());
    const input = screen.getByLabelText(m.studio_cast_look_name()) as HTMLInputElement;
    expect(input.value).toBe('Tour');
    expect(input.readOnly).toBe(true);
    expect((screen.getByLabelText('Face') as HTMLInputElement).disabled).toBe(true);
    expect(
      (screen.getByRole('button', { name: m.common_save() }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: m.common_cancel() }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('stays inert while saving', async () => {
    const { onclose, container } = mount({ isPending: true });
    const form = container.querySelector('form');
    expect(form?.getAttribute('aria-busy')).toBe('true');
    expect((screen.getByLabelText(m.studio_cast_look_name()) as HTMLInputElement).readOnly).toBe(
      true,
    );
    expect((screen.getByLabelText('Face') as HTMLInputElement).disabled).toBe(true);
    expect(
      (screen.getByRole('button', { name: m.common_cancel() }) as HTMLButtonElement).disabled,
    ).toBe(true);
    await fireEvent.keyDown(form!, { key: 'Escape' });
    expect(onclose).not.toHaveBeenCalled();
  });

  it('describes the name only with visible hints', async () => {
    const view = mount();
    const input = screen.getByLabelText(m.studio_cast_look_name()) as HTMLInputElement;
    const ids = () => (input.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
    expect(ids()).toEqual(['cast-look-name-count', 'cast-look-name-help']);

    await fireEvent.input(input, { target: { value: 'Stage' } });
    expect(ids()).toEqual(['cast-look-name-count']);

    await fireEvent.input(input, { target: { value: '' } });
    expect(ids()).toEqual(['cast-look-name-count', 'cast-look-name-help']);

    await fireEvent.input(input, { target: { value: 'Stage' } });
    await view.rerender({
      member: makeCastMember({ references: refs }),
      memberGone: false,
      mode: { kind: 'create' },
      isPending: false,
      serverFields: { name: m.studio_cast_look_name_taken() },
      serverMessage: '',
      onclose: view.onclose,
      onsave: view.onsave,
    });
    expect(ids()).toEqual(['cast-look-name-count', 'cast-look-name-error']);
    expect(screen.getByRole('alert').textContent).toContain(m.studio_cast_look_name_taken());
  });
});
