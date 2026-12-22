import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/svelte';
import TimelineCoverage from './TimelineCoverage.svelte';
import * as m from '$paraglide/messages';

describe('TimelineCoverage', () => {
  it('shows counted coverage and follows the server completeness flag', () => {
    const coverage = {
      sectionsTimed: 2,
      sectionsTotal: 3,
      linesTimed: 5,
      linesTotal: 8,
      inferredWords: 2,
      completeByCounts: false,
    };
    const { rerender } = render(TimelineCoverage, { props: { coverage, complete: true } });
    expect(screen.getByText(m.studio_timeline_complete())).toBeTruthy();
    expect(
      screen.getByText(m.studio_timeline_sections_timed({ timed: '2', total: '3' })),
    ).toBeTruthy();
    expect(screen.getByText(m.studio_timeline_words_guessed({ count: '2' }))).toBeTruthy();
    rerender({ coverage, complete: false });
    expect(screen.getByText(m.studio_timeline_partly_timed())).toBeTruthy();
  });
});
