import { describe, expect, it } from 'vitest';
import { STUDIO_LIMITS } from './limits';

describe('studio contract limits', () => {
  it.each([
    ['projectName', 100],
    ['concept', 8000],
    ['trackTitle', 200],
    ['audioLabel', 60],
    ['tracksPerProject', 64],
    ['artistName', 100],
    ['artistsPerUser', 50],
    ['persona', 4000],
    ['voiceNotes', 2000],
    ['memoryTitle', 120],
    ['memoryBody', 2000],
    ['runBrief', 4000],
    ['styleTags', { items: 40, length: 1000 }],
    ['globalAvoid', { items: 40, length: 1000 }],
    ['sectionDelivery', { items: 12, length: 200 }],
    ['lineDelivery', { items: 6, length: 200 }],
    ['sectionLabel', 60],
    ['avoidWords', { items: 30, length: 40 }],
    ['aestheticReferences', { items: 20, length: 200 }],
    ['themes', { items: 12, length: 60 }],
    ['imagery', { items: 20, length: 120 }],
  ] as const)('pins %s', (field, limit) => {
    expect(STUDIO_LIMITS[field]).toEqual(limit);
  });
});
