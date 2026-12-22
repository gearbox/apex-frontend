import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import SunoDraftBanner from './SunoDraftBanner.svelte';
import * as m from '$paraglide/messages';

describe('SunoDraftBanner', () => {
  it('explains draft review, shows coverage, and lets the user promote it', async () => {
    const onmakecurrent = vi.fn();
    render(SunoDraftBanner, {
      props: {
        coverage: {
          sectionsTimed: 1,
          sectionsTotal: 2,
          linesTimed: 2,
          linesTotal: 3,
          inferredWords: 0,
          completeByCounts: false,
        },
        complete: false,
        onmakecurrent,
      },
    });
    expect(screen.getByText(m.studio_timeline_suno_draft_help())).toBeTruthy();
    expect(screen.getByText(m.studio_timeline_incomplete_storyboard())).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: m.studio_timeline_use_current() }));
    expect(onmakecurrent).toHaveBeenCalledOnce();
  });
});
