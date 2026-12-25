import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { timelineContext, type TimelineDoc } from '$lib/studio/timeline/document';
import type { PlanSection } from '$lib/studio/timeline/order';
import SectionInspector from './SectionInspector.svelte';
import * as m from '$paraglide/messages';

const sections: PlanSection[] = [
  { id: 'a', kind: 'verse', label: 'Verse', delivery: [], instrumental: false },
  { id: 'b', kind: 'chorus', label: 'Chorus', delivery: [], instrumental: false },
];
const ctx = timelineContext(20_000, sections, [
  { section_id: 'a', lines: [{ text: 'First' }] },
  { section_id: 'b', lines: [] },
]);
const doc: TimelineDoc = {
  sections: [
    { section_id: 'a', start_ms: 0, end_ms: 10_000 },
    { section_id: 'b', start_ms: 10_000, end_ms: 20_000 },
  ],
  lines: [],
};

describe('SectionInspector', () => {
  it('sets a boundary to the playhead and offers line timing actions', async () => {
    const onmove = vi.fn();
    const onstart = vi.fn();
    const ontap = vi.fn();
    render(SectionInspector, {
      props: {
        section: sections[0]!,
        sections,
        span: doc.sections[0],
        doc,
        ctx,
        joined: true,
        positionMs: 2500,
        onmove,
        onstart,
        ontap,
        onuntime: vi.fn(),
        oninvalidchange: vi.fn(),
      },
    });
    await fireEvent.click(
      screen.getByRole('button', { name: `Start: ${m.studio_timeline_set_playhead()}` }),
    );
    expect(onmove).toHaveBeenCalledWith('start', 2500);
    expect(
      screen.getByText(m.studio_timeline_lines_timed({ timed: '0', total: '1' })),
    ).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: m.studio_timeline_tap() }) as HTMLButtonElement).disabled,
    ).toBe(false);
    await fireEvent.click(screen.getByRole('button', { name: m.studio_timeline_tap() }));
    expect(ontap).toHaveBeenCalledOnce();
  });

  it('starts an untimed section only while the playhead is in its available window', async () => {
    const onstart = vi.fn();
    render(SectionInspector, {
      props: {
        section: sections[1]!,
        sections,
        span: undefined,
        doc: { sections: [doc.sections[0]!], lines: [] },
        ctx,
        joined: true,
        positionMs: 12_000,
        onmove: vi.fn(),
        onstart,
        ontap: vi.fn(),
        onuntime: vi.fn(),
        oninvalidchange: vi.fn(),
      },
    });
    const start = screen.getByRole('button', { name: m.studio_timeline_start_here() });
    expect((start as HTMLButtonElement).disabled).toBe(false);
    await fireEvent.click(start);
    expect(onstart).toHaveBeenCalledOnce();
  });
});
