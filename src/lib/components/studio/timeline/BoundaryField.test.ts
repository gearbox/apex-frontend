import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import BoundaryField from './BoundaryField.svelte';
import * as m from '$paraglide/messages';

function mount() {
  const oncommit = vi.fn();
  const oninvalidchange = vi.fn();
  render(BoundaryField, {
    props: {
      edge: 'start',
      valueMs: 10_000,
      minMs: 0,
      maxMs: 70_000,
      minStop: 'audio',
      maxStop: 'line',
      positionMs: 12_500,
      oncommit,
      oninvalidchange,
    },
  });
  return { oncommit, oninvalidchange };
}

describe('BoundaryField', () => {
  it('accepts exact time and comma decimal input', async () => {
    const { oncommit } = mount();
    const input = screen.getByLabelText(m.studio_timeline_section_start());
    await fireEvent.input(input, { target: { value: '1:02.345' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(oncommit).toHaveBeenLastCalledWith(62_345);
    await fireEvent.input(input, { target: { value: '62,345' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(oncommit).toHaveBeenLastCalledWith(62_345);
  });

  it('keeps and explains invalid or out of range input', async () => {
    const { oncommit, oninvalidchange } = mount();
    const input = screen.getByLabelText(m.studio_timeline_section_start()) as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'bad time' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(input.value).toBe('bad time');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText(m.studio_timeline_time_invalid())).toBeTruthy();
    expect(oncommit).not.toHaveBeenCalled();
    expect(oninvalidchange).toHaveBeenLastCalledWith(true);

    await fireEvent.input(input, { target: { value: '1:30.000' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(input.value).toBe('1:30.000');
    expect(
      screen.getByText(m.studio_timeline_time_range({ min: '0:00.000', max: '1:10.000' })),
    ).toBeTruthy();
  });

  it('nudges and sets the playhead with limits', async () => {
    const { oncommit } = mount();
    await fireEvent.click(
      screen.getByRole('button', {
        name: m.studio_timeline_nudge({ edge: 'Start', amount: '10' }),
      }),
    );
    expect(oncommit).toHaveBeenLastCalledWith(10_010);
    await fireEvent.click(
      screen.getByRole('button', { name: `Start: ${m.studio_timeline_set_playhead()}` }),
    );
    expect(oncommit).toHaveBeenLastCalledWith(12_500);
    expect(screen.queryByText(m.studio_timeline_stopped_by_line())).toBeNull();
  });
});
