import { describe, expect, it } from 'vitest';
import type { components } from '$lib/api/types';
import {
  buildRunRequest,
  isActiveRun,
  isTerminalRun,
  runFailureIssues,
  runWarningLineNotes,
  type RunFormValues,
  type StudioRun,
} from './runs';

const forms: RunFormValues = {
  plan: {
    brief: '  cinematic indie pop  ',
    language: 'en',
    memoryIds: ['m2', 'm1'],
    autoFill: false,
  },
  lyrics: {
    brief: 'keep the chorus short',
    language: 'sr-Latn',
    minSyllables: '6',
    maxSyllables: '9',
    avoidWords: ['rain', 'fire'],
    memoryIds: ['m1'],
    autoFill: true,
  },
  revise_lyrics: {
    instruction: 'make it warmer',
    minSyllables: '',
    maxSyllables: '',
    avoidWords: [],
    memoryIds: [],
    autoFill: true,
  },
};

function run(overrides: Partial<StudioRun> = {}): StudioRun {
  return {
    id: 'run-1',
    track_id: 'track-1',
    kind: 'lyrics',
    status: 'failed',
    stage: null,
    revision: 2,
    price_tokens: 4,
    model_key: 'model',
    result_plan_version_id: null,
    result_lyrics_version_id: null,
    result_storyboard_id: null,
    result_text: null,
    warnings: [],
    memory_ids_used: [],
    cast_member_ids_used: [],
    error_code: 'lyrics_invalid',
    error_detail: { issues: [{ path: 'sections[1].lines[2].text', code: 'required' }] },
    llm_calls: 1,
    created_at: '2026-11-28T00:00:00Z',
    started_at: null,
    finished_at: null,
    ...overrides,
  };
}

describe('planner run helpers', () => {
  it('builds explicit, immutable request snapshots for each run kind', () => {
    expect(
      buildRunRequest('plan', forms.plan, { planVersionId: null, lyricsVersionId: null }),
    ).toEqual({
      kind: 'plan',
      brief: '  cinematic indie pop  ',
      language: 'en',
      memory_ids: ['m2', 'm1'],
      auto_fill: false,
    });
    const lyrics = buildRunRequest('lyrics', forms.lyrics, {
      planVersionId: 'plan-v7',
      lyricsVersionId: null,
    });
    expect(lyrics).toEqual({
      kind: 'lyrics',
      plan_version_id: 'plan-v7',
      language: 'sr-Latn',
      line_syllables: { min: 6, max: 9 },
      brief: 'keep the chorus short',
      avoid_words: ['rain', 'fire'],
      memory_ids: ['m1'],
      auto_fill: true,
    });
    const targets = { sections: ['section-2'], lines: [{ section_id: 'section-1', line: 0 }] };
    expect(
      buildRunRequest('revise_lyrics', forms.revise_lyrics, {
        planVersionId: 'plan-v7',
        lyricsVersionId: 'lyrics-v3',
        targets,
      }),
    ).toMatchObject({
      kind: 'revise_lyrics',
      lyrics_version_id: 'lyrics-v3',
      targets,
      instruction: 'make it warmer',
    });
    targets.lines[0]!.line = 8;
    expect(
      (
        buildRunRequest('revise_lyrics', forms.revise_lyrics, {
          planVersionId: 'plan-v7',
          lyricsVersionId: 'lyrics-v3',
          targets: { sections: ['section-2'], lines: [{ section_id: 'section-1', line: 0 }] },
        }) as components['schemas']['ReviseLyricsRunRequest']
      ).targets.lines[0],
    ).toEqual({
      section_id: 'section-1',
      line: 0,
    });
  });

  it('rejects invalid ranges, duplicate or oversized avoid words, and empty revise targets', () => {
    expect(() =>
      buildRunRequest(
        'lyrics',
        { ...forms.lyrics, minSyllables: '9', maxSyllables: '3' },
        {
          planVersionId: 'p1',
          lyricsVersionId: null,
        },
      ),
    ).toThrowError(/line_syllables/u);
    expect(() =>
      buildRunRequest(
        'lyrics',
        { ...forms.lyrics, avoidWords: ['rain', 'RAIN'] },
        {
          planVersionId: 'p1',
          lyricsVersionId: null,
        },
      ),
    ).toThrowError(/avoid_words/u);
    expect(() =>
      buildRunRequest('revise_lyrics', forms.revise_lyrics, {
        planVersionId: 'p1',
        lyricsVersionId: 'l1',
        targets: { sections: [], lines: [] },
      }),
    ).toThrowError(/targets/u);
  });

  it('maps warning paths through result section ids and failed issues by input position', () => {
    const succeeded = run({
      status: 'succeeded',
      warnings: [{ code: 'syllable_range_missed', path: 'sections[0].lines[1]' }],
    });
    const lyrics = {
      language: 'en',
      sections: [{ section_id: 'stable-section-id', lines: [{ text: 'one' }, { text: 'two' }] }],
    } as unknown as components['schemas']['LyricsDocument'];
    expect(runWarningLineNotes(succeeded, lyrics).get('stable-section-id')?.get(1)).toHaveLength(1);
    expect(runFailureIssues(run())[0]).toContain('Section 2, line 3');
  });

  it('keeps a run-level sections issue global when its path has no section index', () => {
    expect(
      runFailureIssues(
        run({
          error_detail: {
            issues: [{ path: 'sections', code: 'suno_lyrics_over_limit' }],
          },
        }),
      ),
    ).toEqual([
      "The generated Lyrics are over Suno's 5,000-character limit. Shorten the lyrics and retry.",
    ]);
  });

  it('recognizes queued and running as active, and only the three finished states as terminal', () => {
    expect(isActiveRun(run({ status: 'queued' }))).toBe(true);
    expect(isActiveRun(run({ status: 'running' }))).toBe(true);
    expect(isTerminalRun('succeeded')).toBe(true);
    expect(isTerminalRun('failed')).toBe(true);
    expect(isTerminalRun('cancelled')).toBe(true);
    expect(isTerminalRun('running')).toBe(false);
  });
});
