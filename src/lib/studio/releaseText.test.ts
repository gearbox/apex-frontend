import { describe, expect, it } from 'vitest';
import { releaseTextIssues, releaseTextPatch } from './releaseText';

describe('release text drafts', () => {
  it('normalizes newlines, trims blanks to null and omits unchanged fields', () => {
    expect(
      releaseTextPatch(
        { caption: null, story: 'Story' },
        {
          caption: '  first\nsecond  ',
          story: 'Story',
        },
      ),
    ).toEqual({ caption: 'first second' });
    expect(
      releaseTextPatch(
        { caption: 'Caption', story: 'Story' },
        {
          caption: ' Caption ',
          story: 'Story',
        },
      ),
    ).toEqual({});
    expect(
      releaseTextPatch(
        { caption: 'Caption', story: 'Story' },
        {
          caption: '  ',
          story: ' \n ',
        },
      ),
    ).toEqual({ caption: null, story: null });
  });

  it('counts normalized Unicode code points and validates after NFC', () => {
    expect(releaseTextIssues({ caption: 'é'.repeat(140), story: '' })).toEqual([]);
    expect(releaseTextIssues({ caption: 'e\u0301'.repeat(141), story: '' })).toContainEqual({
      field: 'caption',
      code: 'too_long',
    });
  });
});
