import { describe, expect, it } from 'vitest';
import { availableReferenceLabels, defaultReferenceLabel } from './referenceLabels';

describe('cast reference labels', () => {
  it('uses suggestions case-insensitively and returns the lowest free numbered label', () => {
    expect(availableReferenceLabels([' face ', 'FULL BODY'])).toEqual([
      'Profile',
      'Outfit',
      'Hair',
      'Hands',
      'Texture',
    ]);
    expect(
      defaultReferenceLabel([
        'face',
        'full body',
        'profile',
        'outfit',
        'hair',
        'hands',
        'texture',
        'reference 1',
        'Reference 3',
      ]),
    ).toBe('Reference 2');
  });

  it('starts with the first unused suggestion', () => {
    expect(defaultReferenceLabel(['Face'])).toBe('Full body');
  });
});
