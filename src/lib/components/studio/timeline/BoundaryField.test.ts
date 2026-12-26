import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import BoundaryField from './BoundaryField.svelte';
import * as m from '$paraglide/messages';

function mount() {
  const onmove = vi.fn();
  const onplayhead = vi.fn();
  const props = {
    edge: 'start',
    valueMs: 10_000,
    minMs: 0,
    maxMs: 70_000,
    minStop: 'audio',
    maxStop: 'line',
    onmove,
    onplayhead,
  } as const;
  const { rerender, component } = render(BoundaryField, { props });
  return {
    onmove,
    onplayhead,
    commit: () => component.commit(),
    moveTo: (valueMs: number) => rerender({ ...props, valueMs }),
  };
}

describe('BoundaryField', () => {
  it('accepts exact time and comma decimal input', async () => {
    const { onmove } = mount();
    const input = screen.getByLabelText(m.studio_timeline_section_start());
    await fireEvent.input(input, { target: { value: '1:02.345' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(onmove).toHaveBeenLastCalledWith(62_345);
    await fireEvent.input(input, { target: { value: '62,345' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(onmove).toHaveBeenLastCalledWith(62_345);
  });

  it('keeps and explains invalid or out of range input', async () => {
    const { onmove, commit } = mount();
    const input = screen.getByLabelText(m.studio_timeline_section_start()) as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'bad time' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(input.value).toBe('bad time');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText(m.studio_timeline_time_invalid())).toBeTruthy();
    expect(onmove).not.toHaveBeenCalled();
    expect(commit()).toBe(false);

    await fireEvent.input(input, { target: { value: '1:30.000' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(input.value).toBe('1:30.000');
    expect(
      screen.getByText(m.studio_timeline_time_range({ min: '0:00.000', max: '1:10.000' })),
    ).toBeTruthy();
  });

  it('drops a typed time once the boundary moves in another way', async () => {
    const { onmove, commit, moveTo } = mount();
    const input = screen.getByLabelText(m.studio_timeline_section_start()) as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'bad time' } });
    await fireEvent.blur(input);
    await moveTo(9000);
    expect(input.value).toBe('0:09.000');
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(commit()).toBe(true);
    await moveTo(10_000);
    expect(input.value).toBe('0:10.000');
    expect(onmove).not.toHaveBeenCalled();
  });

  it('asks to nudge and to use the playhead, whatever was typed', async () => {
    const { onmove, onplayhead } = mount();
    const input = screen.getByLabelText(m.studio_timeline_section_start()) as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'bad time' } });
    await fireEvent.click(
      screen.getByRole('button', {
        name: m.studio_timeline_nudge({ edge: 'Start', amount: '10' }),
      }),
    );
    expect(onmove).toHaveBeenLastCalledWith(10_010);
    expect(input.value).toBe('0:10.000');
    await fireEvent.click(
      screen.getByRole('button', { name: `Start: ${m.studio_timeline_set_playhead()}` }),
    );
    expect(onplayhead).toHaveBeenCalledOnce();
    expect(screen.queryByText(m.studio_timeline_stopped_by_line())).toBeNull();
  });
});
