import type { components } from '$lib/api/types';
import { makeStandardImageMedia } from './media';

export type MockArtist = components['schemas']['ArtistOut'];
export type MockMemory = components['schemas']['MemoryOut'];
export type MockCastMember = components['schemas']['CastMemberOut'];
type MockCastMemberSummary = components['schemas']['CastMemberSummary'];
type MockCastReference = components['schemas']['CastReferenceOut'];
type MockCastLook = components['schemas']['CastLookOut'];

export function makeCastReference(overrides: Partial<MockCastReference> = {}): MockCastReference {
  const id = overrides.id ?? '00000000-0000-4000-8000-000000000011';
  const asset = overrides.asset ?? `upload:${id.slice(-12)}`;
  return {
    id,
    label: 'Face',
    position: 0,
    asset,
    media: makeStandardImageMedia(id, { asset_ref: asset }),
    ...overrides,
  };
}

export function makeCastLook(overrides: Partial<MockCastLook> = {}): MockCastLook {
  return {
    id: '00000000-0000-4000-8000-000000000021',
    name: 'Stage',
    reference_ids: [],
    ...overrides,
  };
}

export function makeCastMember(overrides: Partial<MockCastMember> = {}): MockCastMember {
  const now = new Date().toISOString();
  return {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Mira Vale',
    appearance: null,
    description: null,
    references: [],
    looks: [],
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

export function makeCastMemberSummary(
  overrides: Partial<MockCastMemberSummary> = {},
): MockCastMemberSummary {
  const now = new Date().toISOString();
  const member = makeCastMember();
  return {
    id: member.id,
    name: member.name,
    appearance: member.appearance,
    reference_count: member.references.length,
    look_count: member.looks.length,
    cover: member.references[0]?.media ?? null,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

export function makeArtist(overrides: Partial<MockArtist> = {}): MockArtist {
  const now = new Date().toISOString();
  return {
    id: 'artist_mock_001',
    name: 'Mira Vale',
    persona: null,
    voice_notes: null,
    default_language: null,
    aesthetic_references: [],
    style_tags: [],
    global_avoid: [],
    performer_cast_member_id: null,
    suno_voice_id: null,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

export function makeMemory(overrides: Partial<MockMemory> = {}): MockMemory {
  const now = new Date().toISOString();
  return {
    id: 'memory_mock_001',
    artist_id: 'artist_mock_001',
    title: 'The first show',
    body: 'A small room filled with warm light.',
    occurred_on: null,
    themes: [],
    imagery: [],
    salience: 3,
    status: 'active',
    origin: 'user',
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

export function makeCursorPage<Item>(
  items: Item[],
  limit: number,
  hasMore: boolean,
  nextCursor: string | null = null,
) {
  return {
    items,
    limit,
    has_more: hasMore,
    next_cursor: nextCursor,
  };
}

export type MockProjectProfile = components['schemas']['ProjectProfileOut'];
export type MockTrack = components['schemas']['TrackOut'];
type MockTrackDetail = components['schemas']['TrackDetail'];
type MockTrackAudio = components['schemas']['TrackAudioOut'];
type MockPlanVersion = components['schemas']['PlanVersionDetail'];
type MockLyricsVersion = components['schemas']['LyricsVersionDetail'];
export type MockVersionSummary = components['schemas']['VersionSummary'];
type MockSunoExport = components['schemas']['SunoExportOut'];
type MockSunoImportResult = components['schemas']['SunoImportOut'];
type MockSunoGeneration = components['schemas']['SunoGenerationOut'];
type MockSunoSongVersion = components['schemas']['SunoSongVersionOut'];
type MockTimeline = components['schemas']['TimelineOut'];
type MockTimelineSummary = components['schemas']['TimelineSummaryOut'];
export function makeProjectProfile(
  overrides: Partial<MockProjectProfile> = {},
): MockProjectProfile {
  const now = new Date().toISOString();
  return {
    library_project_id: 'project_mock_001',
    name: 'First release',
    description: null,
    artwork: null,
    release_kind: 'single',
    artist_id: null,
    concept: null,
    track_count: 0,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}
export function makeTrack(overrides: Partial<MockTrack> = {}): MockTrack {
  const now = new Date().toISOString();
  return {
    id: 'track_mock_001',
    library_project_id: 'project_mock_001',
    position: 0,
    title: 'First track',
    caption: null,
    story: null,
    artwork: null,
    current_plan_version_id: null,
    current_lyrics_version_id: null,
    current_audio_version_id: null,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}
export function makeTrackDetail(overrides: Partial<MockTrackDetail> = {}): MockTrackDetail {
  return {
    ...makeTrack(),
    current_plan: null,
    current_lyrics: null,
    current_audio: null,
    ...overrides,
  };
}

export function makeTrackAudio(overrides: Partial<MockTrackAudio> = {}): MockTrackAudio {
  const now = new Date().toISOString();
  return {
    id: 'audio_mock_001',
    track_id: 'track_mock_001',
    version_number: 1,
    label: null,
    origin: 'upload',
    external: null,
    asset: {
      media_type: 'audio',
      original: {
        url: '/v1/content/uploads/audio_mock_001',
        width: null,
        height: null,
        content_type: 'audio/mpeg',
        size_bytes: 4_000_000,
        duration_ms: 180_000,
      },
      variants: [],
      asset_ref: 'upload:audio_mock_001',
    },
    duration_ms: 180_000,
    plan_version_id: null,
    lyrics_version_id: null,
    is_current: false,
    current_timeline_id: null,
    timeline_count: 0,
    timeline_complete: null,
    storyboard_count: 0,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}
export function makePlanVersion(overrides: Partial<MockPlanVersion> = {}): MockPlanVersion {
  return {
    id: 'plan_mock_001',
    track_id: 'track_mock_001',
    version_number: 1,
    parent_version_id: null,
    origin: 'user',
    schema_version: 3,
    content_hash: 'hash',
    created_at: new Date().toISOString(),
    is_current: true,
    content: { title: 'First track', instrumental: false, references: [], sections: [] },
    kind: 'plan',
    ...overrides,
  };
}
export function makeLyricsVersion(overrides: Partial<MockLyricsVersion> = {}): MockLyricsVersion {
  return {
    id: 'lyrics_mock_001',
    track_id: 'track_mock_001',
    version_number: 1,
    parent_version_id: null,
    based_on_plan_version_id: 'plan_mock_001',
    origin: 'user',
    schema_version: 1,
    content_hash: 'hash',
    created_at: new Date().toISOString(),
    is_current: true,
    content: { language: 'en', sections: [] },
    kind: 'lyrics',
    ...overrides,
  };
}

function makeTimelineSummary(overrides: Partial<MockTimelineSummary> = {}): MockTimelineSummary {
  return {
    id: 'timeline_mock_001',
    audio_version_id: 'audio_mock_001',
    track_id: 'track_mock_001',
    version_number: 1,
    parent_id: null,
    origin: 'user',
    is_complete: false,
    is_current: false,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

export function makeTimeline(overrides: Partial<MockTimeline> = {}): MockTimeline {
  return {
    ...makeTimelineSummary(overrides),
    content: { sections: [], lines: [] },
    ...overrides,
  };
}

export function makeDetailPeaks(
  fromBucket = 0,
  totalBuckets = 9000,
  bucketCount = 3000,
): components['schemas']['AudioDetailPeaksResponse'] {
  const count = Math.max(0, Math.min(bucketCount, totalBuckets - fromBucket));
  return {
    level: 'detail',
    version: 1,
    bucket_ms: 20,
    total_buckets: totalBuckets,
    from_bucket: Math.max(0, Math.min(totalBuckets, fromBucket)),
    peaks: Array.from({ length: count * 2 }, (_, index) =>
      index % 2 === 0 ? -((index % 16) * 4) : (index % 20) * 4,
    ),
  };
}

export function makeRun(
  overrides: Partial<components['schemas']['RunOut']> = {},
): components['schemas']['RunOut'] {
  return {
    id: 'run_mock_001',
    track_id: 'track_mock_001',
    kind: 'plan',
    status: 'running',
    stage: 'drafting',
    revision: 1,
    price_tokens: 2,
    model_key: 'model_mock',
    result_plan_version_id: null,
    result_lyrics_version_id: null,
    result_storyboard_id: null,
    result_text: null,
    warnings: [],
    memory_ids_used: [],
    cast_member_ids_used: [],
    error_code: null,
    error_detail: null,
    llm_calls: 1,
    created_at: new Date().toISOString(),
    started_at: null,
    finished_at: null,
    ...overrides,
  };
}

export function makeVersionSummary(
  overrides: Partial<MockVersionSummary> = {},
): MockVersionSummary {
  return {
    id: 'version_mock_001',
    kind: 'plan',
    version_number: 1,
    parent_version_id: null,
    based_on_plan_version_id: null,
    origin: 'user',
    schema_version: 3,
    content_hash: 'hash',
    created_at: new Date().toISOString(),
    is_current: true,
    ...overrides,
  };
}

export function makeSunoExport(overrides: Partial<MockSunoExport> = {}): MockSunoExport {
  return {
    target: 'suno',
    renderer_version: 'suno-v6.2026-11',
    plan_version_id: 'plan_mock_001',
    lyrics_version_id: 'lyrics_mock_001',
    title: 'First track',
    style: 'dream pop, warm synths',
    exclude: 'harsh noise',
    lyrics: '[Verse]\nFirst line',
    instrumental: false,
    fields: {
      title: { length: 11, limit: null, within_limit: true },
      style: { length: 25, limit: 1000, within_limit: true },
      exclude: { length: 11, limit: 1000, within_limit: true },
      lyrics: { length: 18, limit: 5000, within_limit: true },
    },
    warnings: [],
    options: null,
    ...overrides,
  };
}

export function makeSunoImportResult(
  overrides: Partial<MockSunoImportResult> = {},
): MockSunoImportResult {
  return {
    dry_run: true,
    plan: { title: 'First track', instrumental: false, references: [], sections: [] },
    lyrics: null,
    plan_unchanged: false,
    lyrics_unchanged: true,
    warnings: [],
    round_trip: { style: true, exclude: true, lyrics: true },
    plan_version: null,
    lyrics_version: null,
    created: false,
    ...overrides,
  };
}

export function makeSunoConnection(
  overrides: Partial<components['schemas']['SunoConnectionOut']> = {},
): components['schemas']['SunoConnectionOut'] {
  return {
    connected: false,
    status: null,
    scopes: null,
    connected_at: null,
    can_generate: false,
    ...overrides,
  };
}
export function makeSunoAccount(
  overrides: Partial<components['schemas']['SunoAccountOut']> = {},
): components['schemas']['SunoAccountOut'] {
  return {
    plan_name: 'Premier',
    credits_remaining: 1200,
    download_credits_remaining: 5,
    monthly_limit: 2500,
    allowed_models: ['V5'],
    can: { generate_custom: false, advanced_controls: true, voices: true, download: true },
    ...overrides,
  };
}
export function makeSunoSong(
  overrides: Partial<components['schemas']['SunoSongOut']> = {},
): components['schemas']['SunoSongOut'] {
  return {
    id: 'song_mock',
    title: 'Suno song',
    duration_ms: 180000,
    created_at: new Date().toISOString(),
    has_lyrics: true,
    image_url: null,
    ...overrides,
  };
}
export function makeSunoSongVersion(
  overrides: Partial<MockSunoSongVersion> = {},
): MockSunoSongVersion {
  const generationId = overrides.generation_id ?? 'suno_generation_mock_001';
  const songId = overrides.id ?? 'suno_song_mock_001';
  return {
    id: songId,
    generation_id: generationId,
    position: 0,
    status: 'complete',
    title: 'Generated Suno song',
    duration_ms: 180_000,
    image_url: null,
    song_url: `https://suno.com/song/${songId}`,
    kept_audio_id: null,
    ...overrides,
  };
}
export function makeSunoGeneration(
  overrides: Partial<MockSunoGeneration> = {},
): MockSunoGeneration {
  const id = overrides.id ?? 'suno_generation_mock_001';
  const now = new Date().toISOString();
  return {
    id,
    track_id: 'track_mock_001',
    status: 'succeeded',
    error_code: null,
    detail: null,
    plan_version_id: 'plan_mock_001',
    lyrics_version_id: 'lyrics_mock_001',
    model: null,
    vocal_gender: null,
    controls: null,
    voice_id: null,
    voice_source: 'none',
    created_at: now,
    submitted_at: now,
    finished_at: now,
    songs: [
      makeSunoSongVersion({ id: `${id}_song_1`, generation_id: id, position: 0 }),
      makeSunoSongVersion({ id: `${id}_song_2`, generation_id: id, position: 1 }),
    ],
    ...overrides,
  };
}
export function makeSunoImportOut(
  overrides: Partial<components['schemas']['SunoSongImportOut']> = {},
): components['schemas']['SunoSongImportOut'] {
  return {
    audio: makeTrackAudio({ origin: 'suno', external: { provider: 'suno', ref: 'song_mock' } }),
    documents: null,
    timing_status: 'skipped',
    timeline: null,
    timing_counts: null,
    reused_asset: false,
    documents_missing: false,
    ...overrides,
  };
}
