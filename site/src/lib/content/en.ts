import type { SectionId } from '../sections';

/**
 * All words on the page. Every claim here must be true in production today or be marked
 * "Coming soon", and must agree with the published terms and privacy policy.
 */
export const copy = {
  meta: {
    title: 'Synthara: one line is enough to start a record',
    description:
      'A full studio on your phone or at your desk: a singer with a past, the lyrics, the song, the artwork and the release, all in one project.',
  },
  brand: 'Synthara',
  topNav: 'Main',
  /** The destination sign on the tram. */
  tramSign: 'Studio',
  cta: 'Open the studio',
  signIn: 'Sign in',
  play: { idle: 'Play this page', loading: 'Tuning up', playing: 'Stop' },
  bar: {
    label: 'Sections',
    start: 'Start',
    why: 'Why',
    artist: 'Artist',
    lyrics: 'Lyrics',
    song: 'Song',
    film: 'Film',
    release: 'Release',
    anywhere: 'Anywhere',
    notes: 'Notes',
    mix: 'Mix',
    open: 'Open',
    cats: (found: number, all: number) => `Cat ${found} of ${all}`,
  },
  start: {
    title: 'One line is enough to start a record.',
    text: 'Synthara is a full studio that picks it up from there: a singer with a past, the lyrics, the song, the artwork and the release, all in one project. On your phone or at your desk.',
    lineLabel: 'Type a line and watch the wire',
    line: 'The last tram home, and I’m the only one on it',
    emptyLine: 'Type a line',
  },
  why: {
    title: 'Most songs die between apps.',
    text: [
      'The words sit in your notes. The melody is a voice memo. The cover is in one service, the mix in another, and the video waits in an editor you open twice a year. Every move loses a little of why you started.',
      'Synthara keeps the artist, the song and the pictures in one project, so each step already knows what came before it.',
    ],
    scraps: [
      'Voice memo 114',
      'lyrics, maybe (note)',
      'cover_final_FINAL2.png',
      'Untitled video project',
      'mix_v7_old.wav',
    ],
  },
  artist: {
    title: 'Every song needs someone to sing it.',
    text: 'Give a voice a name, a sound and a diary. It can be you, or someone you haven’t met yet. Whatever they remember shapes what they sing next.',
    interview: 'Interview Ilka Moth, night tram singer',
    questions: [
      {
        question: 'What do you sing about?',
        answer: 'The last stretch. When the tram is empty and the driver still says goodnight.',
      },
      {
        question: 'What does home sound like?',
        answer: 'Wires, just before the tram arrives. A thin note, a bit flat. I tune to it.',
      },
      {
        question: 'What would you never sing?',
        answer: 'Anything with “forever” in it. I have seen the timetable.',
      },
    ],
    keep: 'Keep it in the diary',
    kept: 'Kept in the diary',
    diary: (count: number) =>
      count === 0
        ? 'Nothing said here counts until you keep it.'
        : count === 1
          ? 'One memory she can sing from.'
          : `${count} memories she can sing from.`,
  },
  lyrics: {
    title: 'Fix one line. Leave the rest alone.',
    text: 'Write the lyrics yourself, or start from a plan and a first draft made with the artist in mind. Then ask for another take on a line, a section or the whole song. You choose what stays, and every version is kept.',
    hint: 'Tap a line to see Ilka’s other idea for it.',
    lines: [
      ['Last tram out, the lights stay on', 'Last tram out, the moths stay on'],
      ['Nobody rings, nobody’s wrong', 'One empty seat for every song'],
      ['The wires hum the note I’m on', 'The wires hold the note too long'],
      ['And I go round till I am home', 'And I go round, and round, and home'],
    ],
  },
  song: {
    title: 'Hear it back tonight.',
    text: [
      'Connect your own Suno account and your artist sings it, in the voice you picked for them. Or bring a recording you made: MP3, M4A, WAV or FLAC, up to 15 minutes.',
      'Follow the lyrics along with the audio, and export captions as LRC or SRT.',
    ],
  },
  film: {
    badge: 'Coming soon',
    title: 'Then the pictures start moving.',
    text: 'Synthara will direct the video, too. It reads the lyrics and the beat, plans the shots, renders takes for each one and cuts your picks to the song.',
    shots: [
      'Wide shot: a lit tram crosses an empty street at night',
      'Close-up: a singer in profile against a rainy window',
      'Insert: a moth circles the ceiling lamp',
      'Overhead shot: tracks curve towards the first light of morning',
    ],
    todayTitle: 'Ready today',
    today:
      'Make stills and short clips from a prompt, and keep a cast: reference pictures of each character, with their outfits and eras saved as looks.',
  },
  release: {
    title: 'Send it out with a cover on.',
    text: [
      'Square artwork, a caption and the story behind the track live right next to the song. When it’s out, add the links, so you always know which version went where.',
      'SoundCloud, Bandcamp, YouTube, Spotify, TikTok, or a tape you handed to a friend. They all count.',
    ],
    coverArtist: 'Ilka Moth',
    coverTitle: 'Lights On',
  },
  anywhere: {
    title: 'The studio fits on the tram.',
    text: [
      'Synthara runs in the browser and installs on your home screen like an app. Save a verse on the way home, open your laptop, and carry on from there.',
      'Same artists, same songs, same tools on both, in English, Russian or Serbian.',
    ],
    picture: 'The same song open on a laptop and on a phone',
  },
  notes: {
    title: 'Liner notes',
    items: [
      {
        question: 'What does it cost?',
        answer:
          'Nothing during Early Access. AI work uses tokens, which we give you. If a run fails on our side, you get them back.',
      },
      {
        question: 'Do I need a Suno account?',
        answer:
          'Only to generate songs inside Synthara, with your own Suno credits. With your own recordings, you never need one.',
      },
      {
        question: 'Who can see my work?',
        answer:
          'There’s no public feed, and we don’t train AI on your work. An AI step sends only what it needs to the provider doing it.',
      },
      {
        question: 'How long do you keep it?',
        answer:
          'What you use in the Studio stays with your project. Other uploads and results are deleted after 7 days, so download what you want to keep.',
      },
      {
        question: 'Can I take it with me?',
        answer:
          'Yes. Copy out the lyrics and style, ready to paste, and export timed captions as LRC or SRT.',
      },
      {
        question: 'Does it work with Claude?',
        answer:
          'Connect it, and Claude can look up your artists, tracks and releases while you talk. It can read them, not change them.',
      },
    ],
  },
  mix: {
    badge: 'Coming soon',
    title: 'Say it, and the song changes.',
    text: 'Soon you’ll rearrange a song by telling Synthara what you want. Here’s a toy version, with the song you’ve just scrolled through. Tap a request, or the blocks themselves.',
    tracks: {
      voice: 'Voice',
      keys: 'Keys',
      strings: 'Strings',
      bass: 'Bass',
      drums: 'Drums',
    },
    /** Column heads. The last one is short to fit a phone. */
    parts: {
      intro: 'Intro',
      verse: 'Verse',
      chorus: 'Chorus',
      bridge: 'Bridge',
      last: 'Last',
    },
    partNames: {
      intro: 'intro',
      verse: 'verse',
      chorus: 'chorus',
      bridge: 'bridge',
      last: 'last chorus',
    },
    /** Name of a block's button, for screen readers. */
    block: (track: string, part: string) => `${track}, ${part}`,
    /** Replies must fit one line on a phone (`en.test.ts`), or the sequencer jumps. */
    requests: {
      dropDrums: { ask: 'Remove the drums', reply: 'Drums are out. More air now.' },
      moreBass: { ask: 'Add more bass', reply: 'Bass is up. Mind the windows.' },
      voiceAlone: { ask: 'Let her sing the verse alone', reply: 'Just her in the verse now.' },
      stringsOnly: { ask: 'Only strings in the bridge', reply: 'The bridge is all strings.' },
      bigFinish: { ask: 'Make the last chorus bigger', reply: 'Everybody in, and louder.' },
      oldTape: { ask: 'Play it from an old tape', reply: 'Found it in a shoebox.' },
    },
    cat: { ask: 'Let the cat mix it', reply: 'The cat has opinions.' },
    reset: { ask: 'Start over', reply: 'Back to the start.' },
    replies: {
      idle: 'Go on, ask for something.',
      undone: 'Back to how it was.',
      block: (track: string, on: boolean, part: string) =>
        `${track} ${on ? 'on' : 'off'}, ${part}.`,
    },
    todayTitle: 'Ready today',
    today:
      'Describe a song and get a plan for it, part by part, then lyrics to fit. Ask for changes to any line or section of the lyrics.',
  },
  /** One cat per section: what a screen reader calls her, and what she says when tapped. */
  cats: {
    start: { label: 'The cat, sitting on the button and waving', says: 'This way in.' },
    why: { label: 'The cat, tangling the line like a ball of yarn', says: 'Mine.' },
    artist: { label: 'The cat, reaching for the moth', says: 'Nearly.' },
    lyrics: { label: 'The cat, sitting on the handwriting', says: 'I was here.' },
    song: { label: 'The cat, riding the waveform', says: 'Wheee.' },
    film: { label: 'The cat, on set, reaching for the moth', says: 'Lunch?' },
    release: { label: 'The cat, asleep on the spinning record', says: 'Zzz.' },
    anywhere: { label: 'The cat, asleep on the laptop', says: 'Do not disturb.' },
    notes: { label: 'The cat, waiting under the liner notes', says: 'Read it all.' },
    mix: { label: 'The cat, supervising the mix', says: 'More bass.' },
    open: {
      label: 'The cat, looking out of the tram window next to the singer',
      says: 'Home.',
    },
  } satisfies Record<SectionId, { label: string; says: string }>,
  open: { before: 'You came in with this:', after: 'Give it someone to sing it.' },
  footer: {
    note: 'Ilka Moth and her song are invented for this page. Suno and Claude are separate services with their own accounts and terms.',
    age: 'Synthara is in Early Access, for adults aged 18 and over.',
    terms: 'Terms',
    privacy: 'Privacy',
    copyright: '© 2026 Synthara',
  },
  notFound: {
    title: 'This stop doesn’t exist.',
    back: 'Back to the start',
  },
} as const;
