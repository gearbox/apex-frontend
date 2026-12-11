import { describe, expect, it } from 'vitest';
import {
  looksLikeSectionHeader,
  parseSectionLyrics,
  SECTION_HEADER_ALIASES,
  serializeSectionLyrics,
} from './lyricsText';
import type { ParsedSectionLyrics } from './lyricsText';
import { SECTION_HEADER_VECTORS } from './sectionHeaderVectors';
import { normalizeText } from './normalize';

describe('section lyrics text format', () => {
  it('serializes and parses normalized lines with deliveries', () => {
    const lines = [
      { text: 'Quiet now', delivery: ['whispered', 'close'] },
      { text: 'Hold the light', delivery: [] },
    ];
    const text = serializeSectionLyrics(lines);
    expect(text).toBe('[whispered, close]\nQuiet now\nHold the light');
    expect(parseSectionLyrics(text).lines).toEqual(lines);
  });

  it('skips blank rows and maps each lyric to its textarea row', () => {
    const parsed: ParsedSectionLyrics = parseSectionLyrics('[soft]\n\nOne\n\nTwo');
    expect(parsed.rows).toEqual([2, 4]);
    expect(parsed.lines).toEqual([
      { text: 'One', delivery: ['soft'] },
      { text: 'Two', delivery: [] },
    ]);
  });

  it.each([
    ['[Verse 2]', 'looks_like_header'],
    ['[a] text', 'reserved_characters'],
    ['[soft]', 'delivery_without_line'],
    ['[soft]\n[loud]\nline', 'delivery_twice'],
    ['[a, , b]\nline', 'empty_delivery'],
    [
      `[${Array.from({ length: 7 }, (_, index) => `tag${index}`).join(', ')}]\nline`,
      'delivery_too_many',
    ],
    [`[${'a'.repeat(201)}]\nline`, 'delivery_too_long'],
    [`${'x'.repeat(301)}`, 'line_too_long'],
    [Array.from({ length: 65 }, () => 'line').join('\n'), 'too_many_lines'],
  ] as const)('reports %s as %s', (text, code) => {
    expect(parseSectionLyrics(text).issues.map((item) => item.code)).toContain(code);
  });

  it.each(SECTION_HEADER_VECTORS)(
    'matches the S2d header vector: $content',
    ({ content, isHeader }) => {
      const delivery = content.split(',').map(normalizeText).filter(Boolean).join(', ');
      expect(looksLikeSectionHeader(delivery)).toBe(isHeader);
    },
  );

  it('checks a bracket row as the server checks its delivery', () => {
    const probes = [
      { row: '[ Final Chorus]', code: 'looks_like_header', delivery: [] },
      { row: '[ Last Verse 2]', code: 'looks_like_header', delivery: [] },
      { row: '[\tFinal Chorus]', code: 'looks_like_header', delivery: [] },
      { row: '[Final\u0085Chorus]', code: 'looks_like_header', delivery: [] },
      { row: '[Chorus\u001F-\u001Fsoft]', code: 'looks_like_header', delivery: [] },
      { row: '[Chorus\u0085-\u0085soft]', code: 'looks_like_header', delivery: [] },
      { row: '[Final Chorus ]', code: 'looks_like_header', delivery: [] },
      { row: '[ break - soft]', code: 'looks_like_header', delivery: [] },
      { row: '[Chorus\uFEFF-\uFEFFsoft]', code: null, delivery: ['Chorus\uFEFF-\uFEFFsoft'] },
      { row: '[whisper - soft]', code: null, delivery: ['whisper - soft'] },
      { row: '[ sub-bass ]', code: null, delivery: ['sub-bass'] },
    ] as const;

    for (const { row, code, delivery } of probes) {
      const parsed = parseSectionLyrics(`${row}\nline`);
      expect(parsed.issues.map(({ code: issueCode }) => issueCode)).toEqual(code ? [code] : []);
      expect(parsed.lines[0]?.delivery).toEqual(delivery);
    }
  });

  it('regression from review comment: [ Final Chorus] is rejected as a delivery row', () => {
    const parsed = parseSectionLyrics('[ Final Chorus]\nline');
    expect(parsed.issues.map(({ code }) => code)).toEqual(['looks_like_header']);
    expect(parsed.lines[0]?.delivery).toEqual([]);
  });

  it('keeps all-empty bracket deliveries as empty_delivery', () => {
    expect(parseSectionLyrics('[ , ]\nline').issues.map(({ code }) => code)).toEqual([
      'empty_delivery',
    ]);
  });

  it.each(['[break - soft]', '[Final chorus]'])('flags %s as a section header row', (row) => {
    expect(parseSectionLyrics(`${row}\nline`).issues.map((issue) => issue.code)).toContain(
      'looks_like_header',
    );
  });

  it.each(['whisper - soft', 'sub-bass'])('accepts [%s] as a delivery tag', (delivery) => {
    expect(parseSectionLyrics(`[${delivery}]\nline`)).toMatchObject({
      lines: [{ text: 'line', delivery: [delivery] }],
      issues: [],
    });
  });

  it('header check is linear', () => {
    const row = `a${' '.repeat(100_000)}x`;
    const started = performance.now();
    expect(looksLikeSectionHeader(row)).toBe(false);
    expect(performance.now() - started).toBeLessThan(50);
  });

  it('checks 20,000-character separator and modifier inputs in linear time', () => {
    const dashHeavy = '- '.repeat(10_000);
    const modifierHeavy = `${'final final '.repeat(1_500)}${'x'.repeat(2_000)}`.slice(0, 20_000);
    const started = performance.now();
    expect(looksLikeSectionHeader(dashHeavy)).toBe(false);
    expect(looksLikeSectionHeader(modifierHeavy)).toBe(false);
    expect(performance.now() - started).toBeLessThan(50);
  });

  it('accepts a 200-character line delivery value and rejects 201 characters', () => {
    expect(parseSectionLyrics(`[${'a'.repeat(200)}]\nline`).issues).toEqual([]);
    expect(parseSectionLyrics(`[${'a'.repeat(201)}]\nline`).issues).toMatchObject([
      { code: 'delivery_too_long', max: 200 },
    ]);
  });

  it('pins the complete backend alias set', () => {
    expect(SECTION_HEADER_ALIASES).toEqual([
      'intro',
      'verse',
      'pre chorus',
      'prechorus',
      'chorus',
      'refrain',
      'post chorus',
      'postchorus',
      'hook',
      'bridge',
      'build',
      'build up',
      'buildup',
      'drop',
      'breakdown',
      'break',
      'instrumental',
      'solo',
      'interlude',
      'outro',
      'end',
      'fade out',
    ]);
  });
});
