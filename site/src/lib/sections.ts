/** The page's sections in reading order. The id is also the DOM id and the anchor. */
export const SECTION_IDS = [
  'start',
  'why',
  'artist',
  'lyrics',
  'song',
  'film',
  'release',
  'anywhere',
  'notes',
  'mix',
  'open',
] as const;

export type SectionId = (typeof SECTION_IDS)[number];
