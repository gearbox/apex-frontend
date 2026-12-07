import { describe, expect, it } from 'vitest';
import {
  EMPTY_SUNO_OPTIONS,
  SUNO_CONTROL_DEFAULT_PERCENT,
  fromPercent,
  optionsFromPlan,
  percentOf,
  sameSunoOptions,
  toGenerationControls,
  toGenerationSinger,
  toWirePlanOptions,
  type SunoOptions,
} from './sunoOptions';

describe('Suno options wire mapping', () => {
  it('maps empty options and the default model to null', () => {
    expect(toWirePlanOptions(EMPTY_SUNO_OPTIONS)).toBeNull();
    expect(toWirePlanOptions({ ...EMPTY_SUNO_OPTIONS, model: '' })).toBeNull();
  });

  it('round-trips every non-empty plan option without changing its values', () => {
    const options: SunoOptions = {
      model: 'v6-wild',
      vocalGender: 'female',
      controls: { weirdness: 0.635, styleInfluence: 0.86, variety: 1 },
    };
    expect(sameSunoOptions(optionsFromPlan(toWirePlanOptions(options)), options)).toBe(true);
  });

  it('uses integer percent only at the slider boundary and keeps server values as given', () => {
    expect(fromPercent(63)).toBe(0.63);
    expect(percentOf(0.635)).toBe(64);
    const options = optionsFromPlan({
      model: 'v6-wild',
      vocal_gender: null,
      controls: { weirdness: 0.635, style_influence: null, variety: null },
    });
    expect(toWirePlanOptions(options)?.controls?.weirdness).toBe(0.635);
  });

  it('filters advanced controls when the account does not allow them', () => {
    expect(
      toGenerationControls({ weirdness: 0.63, styleInfluence: 0.86, variety: 1 }, false),
    ).toEqual({ variety: 1 });
    expect(
      toGenerationControls({ weirdness: 0.63, styleInfluence: 0.86, variety: null }, false),
    ).toBeUndefined();
  });

  it.each([
    { gender: null, allowed: false, expected: undefined },
    { gender: 'female' as const, allowed: false, expected: undefined },
    { gender: 'male' as const, allowed: false, expected: undefined },
    { gender: null, allowed: true, expected: undefined },
    { gender: 'female' as const, allowed: true, expected: 'female' },
    { gender: 'male' as const, allowed: true, expected: 'male' },
  ])('filters the generation singer for $gender with advanced controls $allowed', (input) => {
    expect(toGenerationSinger(input.gender, input.allowed)).toBe(input.expected);
  });

  it('exports Suno’s default slider percent', () => {
    expect(SUNO_CONTROL_DEFAULT_PERCENT).toBe(50);
  });
});
