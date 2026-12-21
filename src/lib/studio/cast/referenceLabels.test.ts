import { describe, expect, it } from 'vitest';
import { availableReferenceLabels, defaultReferenceLabel } from './referenceLabels';

describe('cast reference labels', () => {
  const catalog = (suggestions: readonly string[]) => ({
    suggestions,
    numbered: (index: number) => `Референс ${index}`,
  });

  it('returns localized suggestions in display order', () => {
    expect(availableReferenceLabels([], catalog(['Лицо', 'Волосы']))).toEqual(['Лицо', 'Волосы']);
  });

  it('normalizes both sides when matching localized suggestions', () => {
    expect(availableReferenceLabels([' лицо '], catalog(['Лицо', 'Волосы']))).toEqual(['Волосы']);
  });

  it('does not hide a localized suggestion for an English existing label', () => {
    expect(availableReferenceLabels(['Face'], catalog(['Лицо', 'Волосы']))).toEqual([
      'Лицо',
      'Волосы',
    ]);
  });

  it('uses the catalog formatter for the lowest free numbered label', () => {
    expect(
      defaultReferenceLabel(
        ['Лицо', 'Волосы', 'Профиль', 'Одежда', 'Руки', 'Текстура', 'Референс 1', 'Референс 3'],
        catalog(['Лицо', 'Волосы', 'Профиль', 'Одежда', 'Руки', 'Текстура']),
      ),
    ).toBe('Референс 2');
  });

  it('starts with the first unused localized suggestion', () => {
    expect(defaultReferenceLabel(['Лицо'], catalog(['Лицо', 'Волосы']))).toBe('Волосы');
  });
});
