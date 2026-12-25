import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import TapAlongPanel from './TapAlongPanel.svelte';
import * as m from '$paraglide/messages';

describe('TapAlongPanel', () => {
  it('shows the target line, times, and tap controls', async () => {
    const ontap = vi.fn();
    const onundo = vi.fn();
    render(TapAlongPanel, {
      props: {
        target: { lineIndex: 1, minMs: 0, maxMs: 9000, endMs: 10_000 },
        lines: [
          { lineIndex: 0, text: 'First line' },
          { lineIndex: 1, text: 'Next line' },
        ],
        linesTimed: 1,
        linesTotal: 2,
        linesRemaining: 1,
        canUndo: true,
        ontap,
        onundo,
        onagain: vi.fn(),
        ondone: vi.fn(),
      },
    });
    expect(screen.getAllByText('Next line')).toHaveLength(2);
    expect(
      screen.getByText(m.studio_timeline_lines_timed({ timed: '1', total: '2' })),
    ).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: m.studio_timeline_tap() }));
    await fireEvent.click(screen.getByRole('button', { name: m.studio_timeline_tap_undo() }));
    expect(ontap).toHaveBeenCalledOnce();
    expect(onundo).toHaveBeenCalledOnce();
  });

  it('offers Done when every line is timed and Play again when lines remain', async () => {
    const ondone = vi.fn();
    const onagain = vi.fn();
    const props = {
      target: null,
      lines: [],
      linesTimed: 2,
      linesTotal: 2,
      linesRemaining: 0,
      canUndo: false,
      ontap: vi.fn(),
      onundo: vi.fn(),
      onagain,
      ondone,
    };
    const mounted = render(TapAlongPanel, { props });
    await fireEvent.click(screen.getByRole('button', { name: m.studio_timeline_tap_finish() }));
    expect(screen.getByText(m.studio_timeline_tap_done())).toBeTruthy();
    expect(ondone).toHaveBeenCalledOnce();

    await mounted.rerender({ ...props, linesRemaining: 1 });
    expect(screen.getByText(m.studio_timeline_tap_over({ count: '1' }))).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: m.studio_timeline_tap_again() }));
    expect(onagain).toHaveBeenCalledOnce();
  });
});
