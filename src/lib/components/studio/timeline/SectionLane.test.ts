import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import type { PlanSection } from '$lib/studio/timeline/order';
import SectionLane from './SectionLane.svelte';

const sections = ['Verse', 'Chorus'].map((label): PlanSection => ({
  id: label,
  kind: 'verse',
  label,
  delivery: [],
  instrumental: false,
}));
const spans = [
  { section_id: 'Verse', start_ms: 0, end_ms: 5000 },
  { section_id: 'Chorus', start_ms: 5000, end_ms: 10_000 },
];

// jsdom has no pointer capture and lays nothing out: the lane sits at x = 0, 1 px per 10 ms.
beforeEach(() => {
  HTMLElement.prototype.setPointerCapture = vi.fn();
});
afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'setPointerCapture');
});

function show(selectedId: string | null = 'Chorus') {
  const editing = {
    selectedId,
    onselect: vi.fn(),
    ondragstart: vi.fn(),
    ondrag: vi.fn(),
    ondragend: vi.fn(),
  };
  const props = { sections, spans, durationMs: 10_000, widthPx: 1000 };
  const { container, rerender } = render(SectionLane, { props: { ...props, editing } });
  const setEditing = (on: boolean) => rerender({ ...props, editing: on ? editing : undefined });
  const handle = (edge: string) =>
    container.querySelector<HTMLElement>(`[data-boundary-handle="${edge}"]`)!;
  return { container, editing, handle, setEditing };
}
const at = (clientX: number, pointerId = 1) => ({
  clientX,
  pointerId,
  isPrimary: pointerId === 1,
  button: 0,
});

describe('SectionLane while editing', () => {
  it('shows handles only for the selected section', async () => {
    const { container, editing } = show(null);
    expect(container.querySelector('[data-boundary-handle]')).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: 'Chorus' }));
    expect(editing.onselect).toHaveBeenCalledWith('Chorus');
  });

  it('drags from where the pointer took hold', async () => {
    const { editing, handle } = show();
    await fireEvent.pointerDown(handle('start'), at(490));
    await fireEvent.pointerMove(handle('start'), at(590));
    expect(editing.ondrag).toHaveBeenLastCalledWith({ sectionId: 'Chorus', edge: 'start' }, 6000);
    await fireEvent.pointerUp(handle('start'), at(590));
    expect(editing.ondragend).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('drops the drag on Escape and on pointercancel, and ignores a second finger', async () => {
    const { editing, handle } = show();
    await fireEvent.pointerDown(handle('end'), at(990));
    await fireEvent.pointerDown(handle('start'), at(490, 2));
    await fireEvent.pointerMove(handle('start'), at(300, 2));
    expect(editing.ondragstart).toHaveBeenCalledOnce();
    expect(editing.ondrag).not.toHaveBeenCalled();
    await fireEvent.keyDown(window, { key: 'Escape' });
    expect(editing.ondragend).toHaveBeenLastCalledWith(false);
    await fireEvent.pointerMove(handle('end'), at(800));
    expect(editing.ondrag).not.toHaveBeenCalled();

    await fireEvent.pointerDown(handle('end'), at(990));
    await fireEvent.pointerCancel(handle('end'), at(990));
    expect(editing.ondragend).toHaveBeenCalledTimes(2);
    expect(editing.ondragend).toHaveBeenLastCalledWith(false);
  });

  it('drags again after edit mode ended under a held pointer', async () => {
    const { editing, handle, setEditing } = show();
    await fireEvent.pointerDown(handle('end'), at(990));
    await setEditing(false);
    await setEditing(true);
    await fireEvent.pointerDown(handle('end'), at(990));
    expect(editing.ondragstart).toHaveBeenCalledTimes(2);
  });
});
