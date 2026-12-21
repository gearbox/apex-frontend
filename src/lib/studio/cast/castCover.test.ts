import { describe, expect, it } from 'vitest';
import { makeCastMember, makeCastReference } from '../../../mocks/factories/studio';
import { castCover } from './castCover';

describe('castCover', () => {
  it('uses the reference at position zero regardless of array order', () => {
    const cover = makeCastReference({ id: 'cover', position: 0, label: 'Face' });
    const member = makeCastMember({
      references: [makeCastReference({ id: 'other', position: 1, label: 'Profile' }), cover],
    });

    expect(castCover(member)).toBe(cover.media);
  });

  it('returns null when there is no reference at position zero', () => {
    expect(
      castCover(makeCastMember({ references: [makeCastReference({ id: 'other', position: 1 })] })),
    ).toBeNull();
  });
});
