import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import type { TapTarget } from '$lib/studio/timeline/tapAlong';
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
          { lineIndex: 1, text: 'Sung next' },
        ],
        linesTotal: 2,
        linesRemaining: 1,
        canUndo: true,
        ontap,
        onundo,
        onagain: vi.fn(),
        ondone: vi.fn(),
      },
    });
    expect(screen.getByText('Sung next')).toBeTruthy();
    expect(
      screen.getByText(m.studio_timeline_lines_timed({ timed: '1', total: '2' })),
    ).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: m.studio_timeline_tap_next() }));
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

  it('offers Undo and moves the focus when the lines run out', async () => {
    const onundo = vi.fn();
    const props = {
      target: { lineIndex: 0, minMs: 0, maxMs: 9000, endMs: 10_000 } as TapTarget | null,
      lines: [{ lineIndex: 0, text: 'Only line' }],
      linesTotal: 1,
      linesRemaining: 1,
      canUndo: true,
      ontap: vi.fn(),
      onundo,
      onagain: vi.fn(),
      ondone: vi.fn(),
    };
    const mounted = render(TapAlongPanel, { props });
    const focused = () => document.activeElement?.textContent?.trim();
    await waitFor(() => expect(focused()).toBe(m.studio_timeline_tap_next()));
    await mounted.rerender({ ...props, target: null, linesRemaining: 0 });
    await waitFor(() => expect(focused()).toBe(m.studio_timeline_tap_finish()));
    await fireEvent.click(screen.getByRole('button', { name: m.studio_timeline_tap_undo() }));
    expect(onundo).toHaveBeenCalledOnce();
    await mounted.rerender(props);
    await waitFor(() => expect(focused()).toBe(m.studio_timeline_tap_next()));
  });
});
