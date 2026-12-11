import { describe, expect, it } from 'vitest';
import {
  buildSong,
  draftFromDocuments,
  hasUnsentInput,
  newDraft,
  sameLyrics,
  samePlan,
} from './songDraft';

const plan = {
  title: '  Demo  song ',
  instrumental: false,
  references: [],
  global_style: { tags: [' dream pop '], avoid: [] },
  sections: [
    { id: 'verse', kind: 'verse' as const, label: null, delivery: [], instrumental: false },
    { id: 'chorus', kind: 'chorus' as const, label: null, delivery: [], instrumental: false },
  ],
};

describe('song draft document mapping', () => {
  it('keeps lyrics in plan order even when the stored lyrics are reversed', () => {
    const draft = draftFromDocuments(
      plan,
      {
        language: 'en',
        sections: [
          { section_id: 'chorus', lines: [{ text: 'Chorus line', delivery: [] }] },
          { section_id: 'verse', lines: [{ text: 'Verse line', delivery: ['soft'] }] },
        ],
      },
      { language: '' },
    );
    expect(draft.sections.map((section) => section.id)).toEqual(['verse', 'chorus']);
    expect(draft.sections.map((section) => section.lyrics)).toEqual([
      '[soft]\nVerse line',
      'Chorus line',
    ]);
    expect(buildSong(draft).lyrics?.sections.map((section) => section.section_id)).toEqual([
      'verse',
      'chorus',
    ]);
  });

  it('normalizes NEL whitespace in a typed delivery like the server', () => {
    const draft = draftFromDocuments(plan, null, { language: 'en' });
    draft.sections[0]!.lyrics = '[soft\u0085close]\nVerse line';

    expect(draft.sections[0]!.lyrics).toBe('[soft\u0085close]\nVerse line');
    expect(buildSong(draft).lyrics?.sections[0]?.lines).toEqual([
      { text: 'Verse line', delivery: ['soft close'] },
    ]);
  });

  it('builds defaults and compares the built document with the base canonically', () => {
    const lyrics = {
      language: 'en',
      sections: [{ section_id: 'verse', lines: [{ text: 'Line', delivery: [] }] }],
    };
    const draft = draftFromDocuments({ ...plan, title: 'Demo song' }, lyrics, { language: '' });
    const built = buildSong(draft);
    expect(
      samePlan(built.plan, {
        ...plan,
        title: 'Demo song',
        global_style: { tags: ['dream pop'], avoid: [] },
      }),
    ).toBe(true);
    expect(sameLyrics(built.lyrics, lyrics)).toBe(true);
  });

  it('buildSong carries Suno options when editing another plan field', () => {
    const optionsPlan = {
      ...plan,
      suno: {
        model: 'v6-wild',
        vocal_gender: 'female' as const,
        controls: { weirdness: 0.63, style_influence: 0.86, variety: 1 },
      },
    };
    const draft = draftFromDocuments(optionsPlan, null, { language: 'en' });
    draft.title = 'Changed title';

    expect(buildSong(draft).plan.suno).toEqual(optionsPlan.suno);
  });

  it('canonicalizes empty and fully populated Suno option blocks', () => {
    const emptyDraft = draftFromDocuments(plan, null, { language: 'en' });
    const emptyBuilt = buildSong(emptyDraft).plan;
    expect(emptyBuilt.suno).toBeNull();
    expect(
      samePlan(emptyBuilt, {
        ...emptyBuilt,
        suno: {
          model: null,
          vocal_gender: null,
          controls: { weirdness: null, style_influence: null, variety: null },
        },
      }),
    ).toBe(true);

    const optionsPlan = {
      ...plan,
      suno: {
        model: 'v6-wild',
        vocal_gender: 'female' as const,
        controls: { weirdness: 0.63, style_influence: 0.86, variety: 1 },
      },
    };
    const built = buildSong(draftFromDocuments(optionsPlan, null, { language: 'en' })).plan;
    expect(samePlan(built, optionsPlan)).toBe(true);
  });

  it('keeps lyrics in the draft but hides them from instrumental documents', () => {
    const draft = draftFromDocuments(plan, null, { language: 'en' });
    draft.sections[0]!.lyrics = '[soft]\nVerse line';
    draft.sections[1]!.lyrics = 'Chorus line';
    draft.sections[0]!.instrumental = true;
    const built = buildSong(draft);
    expect(built.lyrics?.sections.map((section) => section.section_id)).toEqual(['chorus']);
    expect(built.hiddenLines.get('verse')).toBe(1);
    draft.instrumental = true;
    expect(buildSong(draft).lyrics).toBeNull();
    expect(draft.sections[0]!.lyrics).toBe('[soft]\nVerse line');
  });

  it('hasUnsentInput: pending delivery, header row, hidden text; false for a clean draft', () => {
    const unsent = (change: (draft: ReturnType<typeof draftFromDocuments>) => void) => {
      const draft = draftFromDocuments(plan, null, { language: 'en' });
      draft.sections[0]!.lyrics = '[soft]\nVerse line';
      change(draft);
      return hasUnsentInput(draft, buildSong(draft));
    };
    expect(unsent(() => {})).toBe(false);
    expect(unsent((draft) => (draft.sections[0]!.lyrics += '\n[whispered]'))).toBe(true);
    expect(unsent((draft) => (draft.sections[0]!.lyrics += '\n[Verse 2]'))).toBe(true);
    expect(unsent((draft) => (draft.sections[0]!.instrumental = true))).toBe(true);
    expect(unsent((draft) => (draft.sections[0]!.kind = 'instrumental'))).toBe(true);
    expect(unsent((draft) => (draft.instrumental = true))).toBe(true);
    // A blank hidden section holds nothing to keep.
    expect(
      unsent((draft) => {
        draft.sections[1]!.instrumental = true;
        draft.sections[1]!.lyrics = ' \n ';
      }),
    ).toBe(false);
  });

  it('counts the rows of hidden text that form no lyric line', () => {
    const draft = draftFromDocuments(plan, null, { language: 'en' });
    draft.instrumental = true;
    draft.sections[0]!.lyrics = '[soft]\n\n';
    expect(buildSong(draft).hiddenLines.get('verse')).toBe(1);
    expect(buildSong(draft).hiddenLines.has('chorus')).toBe(false);
  });

  it('creates only the blank or locked Verse–Chorus template', () => {
    let id = 0;
    const makeId = () => `section-${++id}`;
    expect(newDraft('blank', 'Title', 'en', makeId).sections).toEqual([]);
    expect(
      newDraft('verse_chorus', 'Title', 'en', makeId).sections.map((item) => item.kind),
    ).toEqual(['verse', 'chorus', 'verse', 'chorus', 'bridge', 'chorus']);
  });
});
