import { describe, expect, it } from 'vitest';
import { AUDIO_LABEL_MAX, audioLabelIssue, normalizeAudioLabel } from './audioLabel';

describe('audio label normalization', () => {
  it('31 × U+0344 is too long after NFC', () => {
    expect(audioLabelIssue('\u0344'.repeat(31))).toEqual({
      path: 'label',
      code: 'too_long_after_normalization',
    });
  });

  it('60 emoji are allowed', () => {
    expect(audioLabelIssue('🙂'.repeat(60))).toBeNull();
  });

  it('brackets are reserved', () => {
    expect(audioLabelIssue('Take [final]')).toEqual({
      path: 'label',
      code: 'reserved_characters',
    });
  });

  it('whitespace collapses and blank is null', () => {
    expect(normalizeAudioLabel('  Final\t\n take  ')).toBe('Final take');
    expect(normalizeAudioLabel(' \t\n ')).toBeNull();
  });

  it('exactly 60 code points is allowed, 61 is not', () => {
    expect(Array.from('a'.repeat(AUDIO_LABEL_MAX)).length).toBe(AUDIO_LABEL_MAX);
    expect(audioLabelIssue('a'.repeat(AUDIO_LABEL_MAX))).toBeNull();
    expect(audioLabelIssue('a'.repeat(AUDIO_LABEL_MAX + 1))).toEqual({
      path: 'label',
      code: 'too_long_after_normalization',
    });
  });
});
