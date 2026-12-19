import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { makeCastMember, makeCastReference } from '../../../../mocks/factories/studio';
import * as m from '$paraglide/messages';
import CastReferenceGrid from './CastReferenceGrid.svelte';

afterEach(cleanup);

describe('CastReferenceGrid', () => {
  it('menu offers only valid moves', async () => {
    const member = makeCastMember({
      references: [
        makeCastReference({ id: 'first', position: 0, label: 'Face' }),
        makeCastReference({ id: 'last', position: 1, label: 'Profile' }),
      ],
    });
    render(CastReferenceGrid, {
      props: {
        member,
        onadd: vi.fn(),
        onrename: vi.fn(),
        onreplace: vi.fn(),
        onsetcover: vi.fn(),
        onmove: vi.fn(),
        onremove: vi.fn(),
      },
    });

    await fireEvent.click(
      screen.getByRole('button', { name: m.studio_cast_reference_actions({ label: 'Face' }) }),
    );
    expect(
      screen.queryByRole('menuitem', { name: m.studio_cast_reference_set_cover() }),
    ).toBeNull();
    expect(
      screen.queryByRole('menuitem', { name: m.studio_cast_reference_move_earlier() }),
    ).toBeNull();
    expect(
      screen.getByRole('menuitem', { name: m.studio_cast_reference_move_later() }),
    ).toBeTruthy();

    await fireEvent.click(
      screen.getByRole('button', { name: m.studio_cast_reference_actions({ label: 'Profile' }) }),
    );
    expect(
      screen.getByRole('menuitem', { name: m.studio_cast_reference_set_cover() }),
    ).toBeTruthy();
    expect(
      screen.getByRole('menuitem', { name: m.studio_cast_reference_move_earlier() }),
    ).toBeTruthy();
    expect(
      screen.queryByRole('menuitem', { name: m.studio_cast_reference_move_later() }),
    ).toBeNull();
  });
});
