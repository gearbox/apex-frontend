import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import type { TimelineSummary } from '$lib/queries/studioTimelines';
import TimelineVersions from './TimelineVersions.svelte';
import * as m from '$paraglide/messages';

function makeSummary(number: number, overrides: Partial<TimelineSummary> = {}): TimelineSummary {
  return {
    id: `timeline-${number}`,
    audio_version_id: 'audio-a',
    track_id: 'track-a',
    version_number: number,
    parent_id: number > 1 ? `timeline-${number - 1}` : null,
    origin: number === 2 ? 'aligner' : 'user',
    is_complete: number > 1,
    is_current: false,
    created_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('TimelineVersions', () => {
  it('export closes the mobile sheet', async () => {
    const onexport = vi.fn();
    render(TimelineVersions, {
      props: {
        mode: 'mobile',
        timelines: [makeSummary(1)],
        shownId: 'timeline-1',
        onshow: vi.fn(),
        onsetcurrent: vi.fn(),
        ondelete: vi.fn(async () => true),
        onexport,
      },
    });

    await fireEvent.click(
      screen.getByRole('button', { name: m.studio_timeline_versions({ count: '1' }) }),
    );
    expect(
      screen.getByRole('dialog', { name: m.studio_timeline_versions({ count: '1' }) }),
    ).toBeTruthy();
    await fireEvent.click(
      screen.getByRole('button', { name: m.studio_timeline_actions({ number: '1' }) }),
    );
    await fireEvent.click(screen.getByRole('menuitem', { name: m.studio_timeline_export_lrc() }));

    expect(onexport).toHaveBeenCalledWith(expect.objectContaining({ id: 'timeline-1' }), 'lrc');
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: m.studio_timeline_versions({ count: '1' }) }),
      ).toBeNull(),
    );
  });

  it('disables deletion for current and parent versions, then confirms a leaf delete', async () => {
    const timelines = [
      makeSummary(1),
      makeSummary(2),
      makeSummary(3, { parent_id: 'timeline-1', is_current: true }),
    ];
    const ondelete = vi.fn(async () => true);
    render(TimelineVersions, {
      props: {
        timelines,
        shownId: 'timeline-2',
        onshow: vi.fn(),
        onsetcurrent: vi.fn(),
        ondelete,
        onexport: vi.fn(),
      },
    });

    await fireEvent.click(
      screen.getByRole('button', { name: m.studio_timeline_actions({ number: '1' }) }),
    );
    const blocked = screen.getByRole('menuitem', { name: m.common_delete() });
    expect(blocked.getAttribute('aria-disabled')).toBe('true');
    expect(blocked.textContent).toContain(m.studio_timeline_delete_children_hint());
    await fireEvent.keyDown(blocked, { key: 'Escape' });

    await fireEvent.click(
      screen.getByRole('button', { name: m.studio_timeline_actions({ number: '3' }) }),
    );
    const currentBlocked = screen.getByRole('menuitem', { name: m.common_delete() });
    expect(currentBlocked.getAttribute('aria-disabled')).toBe('true');
    expect(currentBlocked.textContent).toContain(m.studio_timeline_delete_current_hint());
    await fireEvent.keyDown(currentBlocked, { key: 'Escape' });

    await fireEvent.click(
      screen.getByRole('button', { name: m.studio_timeline_actions({ number: '2' }) }),
    );
    await fireEvent.click(screen.getByRole('menuitem', { name: m.common_delete() }));
    expect(
      screen.getByRole('dialog', { name: m.studio_timeline_delete_title({ number: '2' }) }),
    ).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: m.common_delete() }));
    expect(ondelete).toHaveBeenCalledWith('timeline-2');
  });
});
