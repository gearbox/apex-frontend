import { describe, expect, it } from 'vitest';
import {
  casefold,
  isPySpace,
  normalizeBlock,
  normalizeText,
  PY_WHITESPACE,
  PY_WHITESPACE_RUN,
} from './normalize';
import { samePlan } from './songDraft';

describe('studio document normalization', () => {
  it('collapses whitespace and NFC text without producing a phantom comparison', () => {
    expect(normalizeText('  Cafe\u0301  Noir\n  ')).toBe('Café Noir');
    expect(
      samePlan(
        { title: 'Café Noir', instrumental: false, references: [], sections: [] },
        { title: '  Cafe\u0301  Noir ', instrumental: false, references: [], sections: [] },
      ),
    ).toBe(true);
  });

  it('PY_WHITESPACE is exactly Python str.isspace() set', () => {
    // Print this pinned list with: python -c "print([hex(i) for i in range(0x10000) if chr(i).isspace()])"
    const actual = Array.from({ length: 0x10000 }, (_, codePoint) => codePoint).filter(
      (codePoint) => PY_WHITESPACE.test(String.fromCodePoint(codePoint)),
    );
    expect(actual).toEqual([
      0x0009, 0x000a, 0x000b, 0x000c, 0x000d, 0x001c, 0x001d, 0x001e, 0x001f, 0x0020, 0x0085,
      0x00a0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008,
      0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
    ]);
    expect(PY_WHITESPACE_RUN.test('\u0085\u001f')).toBe(true);
    expect(isPySpace('\u0085')).toBe(true);
    expect(isPySpace('\uFEFF')).toBe(false);
  });

  it('normalizes Python whitespace and preserves the non-whitespace BOM', () => {
    expect(normalizeText('a\u0085b')).toBe('a b');
    expect(normalizeText('a\uFEFFb')).toBe('a\uFEFFb');
  });

  it('normalizes block line endings and keeps inner spacing', () => {
    expect(normalizeBlock('  First  line\r\nSecond\r\n  ')).toBe('First  line\nSecond');
    expect(normalizeBlock(' \n\t ')).toBeNull();
    expect(normalizeBlock(undefined)).toBeNull();
  });

  it('folds common casefold differences for duplicate tags', () => {
    expect(casefold('Straße')).toBe(casefold('STRASSE'));
    expect(casefold('ΟΣ')).toBe(casefold('οσ'));
  });
});
