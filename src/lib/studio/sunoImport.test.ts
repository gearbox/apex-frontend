import { expect, it } from 'vitest';
import {
  EMPTY_SUNO_IMPORT_FORM,
  buildImportRequest,
  fillBaseline,
  fillFromSong,
  fillWouldReplace,
  importIssueField,
  importOutcome,
  lineRange,
  pruneFillNotes,
  sameImportRequest,
  type SunoImportResult,
} from './sunoImport';

const version = (version_number: number) =>
  ({ version_number }) as SunoImportResult['plan_version'];
const lyricsDocument = { language: 'en', sections: [] } as SunoImportResult['lyrics'];
const importResult = (
  values: Partial<
    Pick<
      SunoImportResult,
      | 'plan_unchanged'
      | 'lyrics_unchanged'
      | 'plan_version'
      | 'lyrics_version'
      | 'lyrics'
      | 'created'
    >
  >,
) =>
  ({
    plan_unchanged: true,
    lyrics_unchanged: true,
    plan_version: null,
    lyrics_version: null,
    lyrics: null,
    created: false,
    ...values,
  }) as SunoImportResult;

it.each([
  { name: 'nothing changed', input: {}, expected: { kind: 'nothing' } },
  {
    name: 'plan changed',
    input: { plan_unchanged: false, plan_version: version(2) },
    expected: { kind: 'plan', plan: 2 },
  },
  {
    name: 'plan and lyrics changed',
    input: {
      plan_unchanged: false,
      lyrics_unchanged: false,
      plan_version: version(2),
      lyrics_version: version(3),
      lyrics: lyricsDocument,
    },
    expected: { kind: 'plan_and_lyrics', plan: 2, lyrics: 3 },
  },
  {
    name: 'plan changed and lyrics cleared',
    input: {
      plan_unchanged: false,
      lyrics_unchanged: false,
      plan_version: version(2),
      lyrics: null,
    },
    expected: { kind: 'plan_lyrics_cleared', plan: 2 },
  },
  {
    name: 'lyrics changed',
    input: {
      lyrics_unchanged: false,
      lyrics_version: version(3),
      lyrics: lyricsDocument,
    },
    expected: { kind: 'lyrics', lyrics: 3 },
  },
  {
    name: 'lyrics cleared without creating a version',
    input: {
      created: false,
      plan_unchanged: true,
      lyrics_unchanged: false,
      lyrics: null,
    },
    expected: { kind: 'lyrics_cleared' },
  },
])('classifies the import response when $name', ({ input, expected }) => {
  expect(importOutcome(importResult(input))).toEqual(expected);
});

it('builds an exact, non-normalized preview request and compares each field', () => {
  const request = buildImportRequest({
    ...EMPTY_SUNO_IMPORT_FORM,
    style: ' rock,  dream pop ',
    exclude: '',
    lyrics: 'First line\r\nSecond line',
    title: '',
    instrumental: 'keep',
    language: '',
  });
  expect(request).toEqual({
    style: ' rock,  dream pop ',
    exclude: '',
    lyrics: 'First line\r\nSecond line',
    title: null,
    instrumental: null,
    language: null,
  });
  expect(sameImportRequest(request, { ...request })).toBe(true);
  expect(sameImportRequest(request, { ...request, style: request.style + '!' })).toBe(false);
});

it.each([
  ['a\nb\nc', 1, { start: 0, end: 1 }],
  ['a\r\nb\rc', 2, { start: 3, end: 4 }],
  ['a\r\nb\rc', 3, { start: 5, end: 6 }],
  ['a\nb', 3, null],
])('selects line %s in pasted text', (text, line, expected) => {
  expect(lineRange(text, line)).toEqual(expected);
});

it.each([
  ['plan.global_style.avoid[0]', 'exclude'],
  ['artist.global_avoid[0]', 'exclude'],
  ['plan.global_style.tags[0]', 'style'],
  ['plan.tempo_bpm', 'style'],
  ['artist.style_tags[0]', 'style'],
  ['lyrics.sections[0].lines[1].text', 'lyrics'],
  ['plan.sections[0].lines[1].text', 'lyrics'],
  ['title', null],
])('places import issue path %s under exactly one destination', (path, field) => {
  expect(importIssueField(path)).toBe(field);
});

const songDetail = (overrides: Record<string, unknown> = {}) =>
  ({
    id: 'song-1',
    title: 'Suno title',
    duration_ms: 180000,
    created_at: '2026-01-01T00:00:00Z',
    image_url: null,
    has_lyrics: true,
    style: 'dream pop',
    exclude: 'metal',
    lyrics: '[Verse]\nhello',
    options: {
      model: 'v6-wild',
      weirdness: 0.635,
      style_influence: 0.86,
      variety: 1,
    },
    max_mode: false,
    ...overrides,
  }) as import('$lib/api/types').components['schemas']['SunoSongDetailOut'];

it.each(
  [true, false].flatMap((hasLyrics) =>
    [false, true].flatMap((longTitle) =>
      [null, songDetail().options].flatMap((options) =>
        [false, true].flatMap((maxMode) =>
          [null, 'female' as const].flatMap((singer) =>
            (['keep', 'on', 'off'] as const).map((instrumental) => ({
              hasLyrics,
              longTitle,
              options,
              maxMode,
              singer,
              instrumental,
            })),
          ),
        ),
      ),
    ),
  ),
)('fills a song across lyrics, title, options and instrumental combinations %#', (input) => {
  const title = input.longTitle ? 'x'.repeat(201) : 'Suno title';
  const form = {
    ...EMPTY_SUNO_IMPORT_FORM,
    instrumental: input.instrumental,
    language: 'fr',
    options: { mode: 'keep' as const },
  };
  const result = fillFromSong(
    form,
    songDetail({
      title,
      has_lyrics: input.hasLyrics,
      lyrics: input.hasLyrics ? '[Verse]\nhello' : '',
      options: input.options,
      max_mode: input.maxMode,
    }),
    { currentPlanVocalGender: input.singer },
  );
  const effectiveInstrumental = input.hasLyrics ? input.instrumental : 'on';
  expect(result.form).toMatchObject({
    style: 'dream pop',
    exclude: 'metal',
    lyrics: input.hasLyrics ? '[Verse]\nhello' : '',
    title: input.longTitle ? '' : title,
    instrumental: effectiveInstrumental,
    language: 'fr',
  });
  if (input.options === null) expect(result.form.options.mode).toBe('keep');
  else {
    expect(result.form.options).toMatchObject({
      mode: 'set',
      maxMode: input.maxMode,
      songTitle: title,
      value: {
        model: 'v6-wild',
        vocalGender: effectiveInstrumental === 'on' ? null : input.singer,
        controls: { weirdness: 0.635, styleInfluence: 0.86, variety: 1 },
      },
    });
  }
  expect(result.notes).toEqual([
    ...(input.longTitle ? ['title_too_long'] : []),
    ...(!input.hasLyrics ? ['no_lyrics_instrumental'] : []),
    ...(input.maxMode ? ['max_mode'] : []),
  ]);
});

it('asks before replacing any typed field, option choice or instrumental choice', () => {
  const filled = fillFromSong(EMPTY_SUNO_IMPORT_FORM, songDetail(), {
    currentPlanVocalGender: null,
  }).form;
  expect(fillWouldReplace(EMPTY_SUNO_IMPORT_FORM, filled)).toBe(false);
  expect(fillWouldReplace(filled, filled)).toBe(false);
  for (const field of ['style', 'exclude', 'lyrics', 'title'] as const) {
    expect(fillWouldReplace({ ...EMPTY_SUNO_IMPORT_FORM, [field]: 'typed' }, filled)).toBe(true);
  }
  expect(
    fillWouldReplace(
      { ...EMPTY_SUNO_IMPORT_FORM, instrumental: 'off' },
      { ...filled, instrumental: 'on' },
    ),
  ).toBe(true);
  expect(fillWouldReplace({ ...EMPTY_SUNO_IMPORT_FORM, options: { mode: 'clear' } }, filled)).toBe(
    true,
  );
});

it('prunes fill notes when the field they describe changes', () => {
  const filled = fillFromSong(
    EMPTY_SUNO_IMPORT_FORM,
    songDetail({
      title: 'x'.repeat(201),
      has_lyrics: false,
      lyrics: '',
      max_mode: true,
    }),
    { currentPlanVocalGender: null },
  );
  expect(filled.notes).toEqual(['title_too_long', 'no_lyrics_instrumental', 'max_mode']);
  const baseline = fillBaseline(filled.form);
  expect(baseline).toEqual({ title: '', instrumental: 'on', optionsMode: 'set' });
  expect(pruneFillNotes(filled.notes, filled.form, baseline)).toEqual(filled.notes);

  expect(pruneFillNotes(filled.notes, { ...filled.form, title: 'Typed title' }, baseline)).toEqual([
    'no_lyrics_instrumental',
    'max_mode',
  ]);
  expect(pruneFillNotes(filled.notes, { ...filled.form, instrumental: 'off' }, baseline)).toEqual([
    'title_too_long',
    'max_mode',
  ]);
  expect(
    pruneFillNotes(filled.notes, { ...filled.form, options: { mode: 'clear' } }, baseline),
  ).toEqual(['title_too_long', 'no_lyrics_instrumental']);
});

it('keeps, clears and sets options as distinct request states without rounding values', () => {
  const keep = buildImportRequest(EMPTY_SUNO_IMPORT_FORM);
  const clear = buildImportRequest({ ...EMPTY_SUNO_IMPORT_FORM, options: { mode: 'clear' } });
  const set = buildImportRequest({
    ...EMPTY_SUNO_IMPORT_FORM,
    options: {
      mode: 'set',
      value: {
        model: 'v6-wild',
        vocalGender: 'female',
        controls: { weirdness: 0.635, styleInfluence: 0.86, variety: 1 },
      },
      maxMode: true,
      songTitle: 'Suno title',
    },
  });
  expect('suno_options' in keep).toBe(false);
  expect(clear.suno_options).toBeNull();
  expect(set.suno_options).toEqual({
    model: 'v6-wild',
    vocal_gender: 'female',
    controls: { weirdness: 0.635, style_influence: 0.86, variety: 1 },
  });
  expect(sameImportRequest(keep, clear)).toBe(false);
  expect(sameImportRequest(clear, set)).toBe(false);
  expect(sameImportRequest(set, { ...set })).toBe(true);
  expect(
    sameImportRequest(set, {
      ...set,
      suno_options: { ...set.suno_options!, vocal_gender: null },
    }),
  ).toBe(false);
});

it('routes Suno option validation issues to the options fieldset', () => {
  expect(importIssueField('suno.model')).toBe('options');
  expect(importIssueField('Suno.controls.weirdness')).toBe('options');
});
