/**
 * Contract §10 “Header examples” (S2d W4); update both repos together. Each vector is tested as
 * the normalized, comma-joined delivery string passed to looksLikeSectionHeader, matching the
 * string checked by the server.
 * The ten song headers are from apex/tests/fixtures/suno/header_separators.lyrics.txt.
 */
export const SECTION_HEADER_VECTORS: ReadonlyArray<{ content: string; isHeader: boolean }> = [
  { content: 'Chorus: soft, airy', isHeader: true },
  { content: 'Chorus - soft, airy', isHeader: true },
  { content: 'Chorus – soft', isHeader: true },
  { content: 'Chorus — soft', isHeader: true },
  { content: 'Chorus | soft', isHeader: true },
  { content: 'Chorus|soft', isHeader: true },
  { content: 'Pre-Chorus - lift', isHeader: true },
  { content: 'Verse 1 - x: y', isHeader: true },
  { content: 'Final Chorus - restrained', isHeader: true },
  { content: 'Last Verse 2', isHeader: true },
  { content: 'Chorus-soft', isHeader: false },
  {
    content: 'Spoken word intro with heavy reverb, distant crowd noise, rain',
    isHeader: false,
  },
  { content: 'Drop - instrumental, riser', isHeader: true },

  {
    content: 'Intro - deep sub pressure, sparse broken percussion, empty space, no melodic lead',
    isHeader: true,
  },
  { content: 'Verse 1 - thin intimate detached vocal, minimal bass pulse', isHeader: true },
  {
    content:
      'Drop - massive clean sub-bass, syncopated halftime drums, sparse hostile bass movement',
    isHeader: true,
  },
  { content: 'Chorus - fragile close vocal floating above overwhelming sub-bass', isHeader: true },
  {
    content:
      'Instrumental - deep bass pressure, broken drums, isolated cold high tones, large gaps',
    isHeader: true,
  },
  { content: 'Verse 2 - thin intimate detached vocal, minimal bass pulse', isHeader: true },
  {
    content: 'Bridge - drums recede, enormous sustained sub, voice exposed and distant',
    isHeader: true,
  },
  {
    content:
      'Drop - instrunental, heavy clean sub impact, broken halftime rhythm, minimal upper register',
    isHeader: true,
  },
  { content: 'Final Chorus - restrained fragile vocal, no vocal climax', isHeader: true },
  { content: 'Outro - vocal disappears first; sub-bass and empty space remain', isHeader: true },

  { content: 'whisper - soft', isHeader: false },
  { content: 'sub-bass', isHeader: false },
  { content: 'x'.repeat(61), isHeader: false },
  { content: 'break - soft', isHeader: true },
  { content: 'Final chorus', isHeader: true },
  { content: ' Final Chorus', isHeader: true },
  { content: ' Last Verse 2', isHeader: true },
  { content: '\tFinal Chorus', isHeader: true },
  { content: 'Final Chorus ', isHeader: true },
  { content: '  Chorus  -  soft  ', isHeader: true },
  { content: 'Final', isHeader: false },
  { content: 'Final ', isHeader: false },
  { content: 'chorus | airy', isHeader: true },
  { content: 'Pre-Chorus 2 - lift', isHeader: true },
  { content: 'Chorus\u00A0-\u00A0soft', isHeader: true },
  { content: 'Chorus\u0085-\u0085soft', isHeader: true },
  { content: 'Chorus\u001F-\u001Fsoft', isHeader: true },
  { content: 'Chorus\uFEFF-\uFEFFsoft', isHeader: false },
  { content: 'Final\u0085Chorus', isHeader: true },
  { content: 'Verse 2', isHeader: true },
  { content: 'Chorus: whispered', isHeader: true },
  { content: 'PRE-CHORUS 12', isHeader: true },
  { content: 'Refrain', isHeader: true },
  { content: 'Fade Out', isHeader: true },
  { content: 'End', isHeader: true },
  { content: 'Verse 123', isHeader: false },
  { content: 'Verse2', isHeader: false },
  { content: 'whispered', isHeader: false },
  { content: 'Versed', isHeader: false },
  // The backend drops one modifier only, so this second “final” prevents a match.
  { content: 'final final chorus', isHeader: false },
];
