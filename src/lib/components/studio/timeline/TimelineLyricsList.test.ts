import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import type { components } from '$lib/api/types';
import { orderLyrics } from '$lib/studio/timeline/order';
import TimelineLyricsList from './TimelineLyricsList.svelte';
import * as m from '$paraglide/messages';

type PlanSection = components['schemas']['PlanSection'];
type LyricsSection = components['schemas']['LyricsSection'];

describe('TimelineLyricsList', () => {
  it('selects a section for editing and marks the next tap target', async () => {
    const plan = [
      { id: 'verse', kind: 'verse', label: 'Verse', delivery: [], instrumental: false },
    ] as PlanSection[];
    const groups = orderLyrics(plan, [
      { section_id: 'verse', lines: [{ text: 'First line' }, { text: 'Second line' }] },
    ] as LyricsSection[]);
    const onselectsection = vi.fn();
    render(TimelineLyricsList, {
      props: {
        groups,
        sectionSpans: [{ section_id: 'verse', start_ms: 0, end_ms: 4000 }],
        lineSpans: [],
        currentMs: 0,
        follow: false,
        selectedSectionId: 'verse',
        onselectsection,
        nextLineKey: 'verse:1',
        onseek: vi.fn(),
      },
    });
    const edit = screen.getByRole('button', {
      name: m.studio_timeline_edit_section({ section: 'Verse' }),
    });
    expect(edit.getAttribute('aria-pressed')).toBe('true');
    await fireEvent.click(edit);
    expect(onselectsection).toHaveBeenCalledWith('verse');
    expect(screen.getByText('Second line').closest('li')?.className).toContain('ring-warning');
  });

  it('highlights the line under the playhead and seeks only from timed lines', async () => {
    const plan = [
      { id: 'verse', kind: 'verse', delivery: [], instrumental: false },
      { id: 'instrumental', kind: 'instrumental', delivery: [], instrumental: true },
    ] as PlanSection[];
    const groups = orderLyrics(plan, [
      { section_id: 'verse', lines: [{ text: 'First line' }, { text: 'Second line' }] },
    ] as LyricsSection[]);
    const onseek = vi.fn();
    render(TimelineLyricsList, {
      props: {
        groups,
        sectionSpans: [{ section_id: 'verse', start_ms: 0, end_ms: 4000 }],
        lineSpans: [
          { section_id: 'verse', line_index: 0, start_ms: 1000, end_ms: 2000, words: [] },
        ],
        currentMs: 1500,
        follow: false,
        onseek,
      },
    });
    const active = screen.getByRole('button', { name: /0:01\.00 First line/ });
    expect(active.getAttribute('aria-current')).toBe('time');
    await fireEvent.click(active);
    expect(onseek).toHaveBeenCalledWith(1000);
    expect(screen.getAllByText(m.studio_timeline_not_timed()).length).toBeGreaterThan(0);
    expect(screen.getAllByText(m.studio_section_kind_instrumental())).toHaveLength(2);
  });
});
