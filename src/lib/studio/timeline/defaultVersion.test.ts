import { describe, expect, it } from 'vitest';
import type { TimelineSummary } from './defaultVersion';
import { defaultTimelineVersion } from './defaultVersion';

function summary(overrides: Partial<TimelineSummary> = {}): TimelineSummary {
  return {
    id: 'timeline-1',
    audio_version_id: 'audio-1',
    track_id: 'track-1',
    version_number: 1,
    parent_id: null,
    origin: 'user',
    is_complete: false,
    is_current: false,
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('defaultTimelineVersion', () => {
  it('prefers current, then newest aligner, then newest version', () => {
    const oldest = summary({ id: 'old', version_number: 1 });
    const draft = summary({ id: 'draft', version_number: 2, origin: 'aligner' });
    const newest = summary({ id: 'new', version_number: 3 });
    expect(defaultTimelineVersion([newest, draft, oldest])?.id).toBe('draft');
    expect(
      defaultTimelineVersion([newest, draft, oldest, summary({ id: 'current', is_current: true })])
        ?.id,
    ).toBe('current');
    expect(defaultTimelineVersion([newest, oldest])?.id).toBe('new');
  });
});
