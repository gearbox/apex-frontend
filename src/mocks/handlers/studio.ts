import { http, HttpResponse, type DefaultBodyType } from 'msw';
import type { components } from '$lib/api/types';
import {
  makeArtist,
  makeCursorPage,
  makeMemory,
  makeProjectProfile,
  makeTrack,
  makeTrackDetail,
  makeTrackAudio,
  makePlanVersion,
  makeLyricsVersion,
  makeVersionSummary,
  makeSunoExport,
  makeSunoGeneration,
  makeSunoImportResult,
  makeSunoImportOut,
  makeSunoSongVersion,
  makeTimeline,
  type MockProjectProfile,
  type MockTrack,
  type MockArtist,
  type MockMemory,
  type MockVersionSummary,
} from '../factories/studio';
import {
  addMockTimeline,
  listMockTimelines,
  resetMockTimelines,
  type Timeline as MockTimeline,
} from '../fixtures/studioTimelines';
import { makeAudioMediaObject, makeStandardImageMedia } from '../factories/media';
import { makeLibraryAssetItem } from '../factories/library';
import { MOCK_BASE_URL as BASE } from '../config';
import { sectionDisplayName } from '$lib/studio/sections';
import { optionsFromPlan, toWirePlanOptions } from '$lib/studio/sunoOptions';
import { compareReleases, type TrackRelease } from '$lib/studio/releases';
import { normalizeBlock, normalizeText } from '$lib/studio/normalize';
import { codePointLength } from '$lib/studio/text';
import { STUDIO_LIMITS } from '$lib/studio/limits';
import { getMockChat, getMockMemoryDraft } from './chat';
import {
  getMockLibraryAsset,
  registerMockLibraryAsset,
  setMockLibraryAssetHeld,
  setMockLibraryAssetHolders,
} from '../fixtures/libraryAssets';
import {
  getMockCastMember,
  resetMockCastStore,
  setMockCastMemberPerformer,
  setMockCastPerformer,
} from '../fixtures/studioCast';

type ArtistCreate = components['schemas']['ArtistCreate'];
type ArtistPatch = components['schemas']['ArtistPatch'];
type MemoryCreate = components['schemas']['MemoryCreate'];
type MemoryPatch = components['schemas']['MemoryPatch'];
type MockPlanVersion = components['schemas']['PlanVersionDetail'];
type MockLyricsVersion = components['schemas']['LyricsVersionDetail'];
type MockVersion = MockPlanVersion | MockLyricsVersion;
type MockSunoGeneration = components['schemas']['SunoGenerationOut'];
type SunoGenerationCreate = components['schemas']['SunoGenerationCreate'];

function mockVoiceId(
  body: SunoGenerationCreate,
  usesArtistVoice: boolean,
  artistVoiceId: string | null,
): string | null {
  if (body.voice_id !== undefined) return body.voice_id;
  return usesArtistVoice ? artistVoiceId : null;
}

function mockVoiceSource(
  body: SunoGenerationCreate,
  usesArtistVoice: boolean,
): 'artist' | 'request' | 'none' {
  if (usesArtistVoice) return 'artist';
  return body.voice_id ? 'request' : 'none';
}

let artists: MockArtist[] = [];
let memories: MockMemory[] = [];
let nextArtistId = 1;
let nextMemoryId = 1;
let profiles: MockProjectProfile[] = [];
let tracks: MockTrack[] = [];
let trackArtwork = new Map<string, string>();
let projectArtwork = new Map<string, string>();
let lastArtworkRefs = new Set<string>();
let libraryNames = new Map<string, string>();
let nextTrackId = 1;
let versions: MockVersion[] = [];
let nextVersionId = 1;
let nextSectionId = 1;
let audioByTrack = new Map<string, components['schemas']['TrackAudioOut'][]>();
let nextAudioId = 1;
let releasesByTrack = new Map<string, TrackRelease[]>();
let nextReleaseId = 1;
const sunoAttempts = new Map<string, number>();
let sunoGenerations = new Map<string, MockSunoGeneration[]>();
let sunoIdempotency = new Map<
  string,
  { trackId: string; body: string; generation: MockSunoGeneration }
>();
let nextSunoGenerationId = 1;
let nextSunoSongId = 1;
let autoAdvanceSunoGenerations = import.meta.env.DEV;
let nextAudioVersionByTrack = new Map<string, number>();

function storeSunoGeneration(generation: MockSunoGeneration): void {
  const forTrack = sunoGenerations.get(generation.track_id) ?? [];
  const index = forTrack.findIndex((item) => item.id === generation.id);
  if (index >= 0) forTrack[index] = generation;
  else forTrack.unshift(generation);
  sunoGenerations.set(generation.track_id, forTrack);
}

export function setSunoMockAutoAdvance(value: boolean): void {
  autoAdvanceSunoGenerations = value;
}

export function advanceSunoGeneration(
  id: string,
  to?: 'submitted' | 'streaming' | 'complete' | 'failed',
  errorCode: components['schemas']['SunoGenerationErrorCode'] = 'suno_generation_failed',
): MockSunoGeneration | null {
  const generation = [...sunoGenerations.values()].flat().find((item) => item.id === id);
  if (!generation) return null;
  let target =
    to ??
    (generation.status === 'queued'
      ? 'submitted'
      : generation.songs.some((song) => song.status === 'pending')
        ? 'streaming'
        : 'complete');
  const effectiveErrorCode =
    generation.voice_id === 'voice-gone' && target === 'submitted'
      ? 'suno_voice_not_found'
      : errorCode;
  if (effectiveErrorCode === 'suno_voice_not_found') target = 'failed';
  const now = new Date().toISOString();
  let updated: MockSunoGeneration;
  if (target === 'submitted') {
    updated = {
      ...generation,
      status: 'submitted',
      submitted_at: now,
      songs: [
        makeSunoSongVersion({
          id: `suno_song_mock_${nextSunoSongId++}`,
          generation_id: id,
          position: 0,
          status: 'pending',
          duration_ms: null,
        }),
        makeSunoSongVersion({
          id: `suno_song_mock_${nextSunoSongId++}`,
          generation_id: id,
          position: 1,
          status: 'pending',
          duration_ms: null,
        }),
      ],
    };
  } else if (target === 'streaming') {
    updated = {
      ...generation,
      status: 'submitted',
      songs: generation.songs.map((song) => ({
        ...song,
        status: 'streaming',
      })),
    };
  } else if (target === 'failed') {
    updated = {
      ...generation,
      status: 'failed',
      error_code: effectiveErrorCode,
      detail: effectiveErrorCode === 'suno_request_refused' ? { suno_code: 'MOCK_REFUSED' } : null,
      finished_at: now,
      songs: generation.songs.map((song) => ({ ...song, status: 'error' })),
    };
  } else {
    updated = {
      ...generation,
      status: 'succeeded',
      error_code: null,
      finished_at: now,
      songs: generation.songs.map((song) => ({
        ...song,
        status: 'complete',
        duration_ms: 180_000,
      })),
    };
  }
  storeSunoGeneration(updated);
  return updated;
}
export function setStudioMockLibraryName(
  id: string,
  name: string,
  description?: string | null,
): void {
  libraryNames.set(id, name);
  profiles = profiles.map((profile) =>
    profile.library_project_id === id
      ? { ...profile, name, ...(description !== undefined ? { description } : {}) }
      : profile,
  );
}

export function studioMockTrackCount(projectId: string): number {
  return tracks.filter((track) => track.library_project_id === projectId).length;
}
export function removeStudioMockProject(projectId: string): void {
  profiles = profiles.filter((profile) => profile.library_project_id !== projectId);
  libraryNames.delete(projectId);
}

export function resetStudioMockStore(): void {
  for (const ref of lastArtworkRefs) setMockLibraryAssetHeld(ref, false);
  resetMockCastStore();
  artists = [];
  memories = [];
  nextArtistId = 1;
  nextMemoryId = 1;
  profiles = [];
  tracks = [];
  trackArtwork = new Map();
  projectArtwork = new Map();
  lastArtworkRefs = new Set();
  libraryNames = new Map();
  nextTrackId = 1;
  versions = [];
  nextVersionId = 1;
  nextSectionId = 1;
  audioByTrack = new Map();
  resetMockTimelines();
  nextAudioId = 1;
  releasesByTrack = new Map();
  nextReleaseId = 1;
  sunoAttempts.clear();
  sunoGenerations = new Map();
  sunoIdempotency = new Map();
  nextSunoGenerationId = 1;
  nextSunoSongId = 1;
  autoAdvanceSunoGenerations = import.meta.env.DEV;
  nextAudioVersionByTrack = new Map();
}

export function getMockTrackAudio(
  audioId: string,
): components['schemas']['TrackAudioOut'] | undefined {
  return [...audioByTrack.values()].flat().find((audio) => audio.id === audioId);
}

export function updateMockTrackAudio(
  audioId: string,
  update: (audio: components['schemas']['TrackAudioOut']) => components['schemas']['TrackAudioOut'],
): components['schemas']['TrackAudioOut'] | undefined {
  for (const [trackId, items] of audioByTrack) {
    const index = items.findIndex((audio) => audio.id === audioId);
    if (index < 0) continue;
    const updated = update(items[index]);
    audioByTrack.set(
      trackId,
      items.map((audio, itemIndex) => (itemIndex === index ? updated : audio)),
    );
    return updated;
  }
  return undefined;
}

export function getMockStudioVersion(id: string): MockVersion | undefined {
  return versions.find((version) => version.id === id);
}

export function addMockStudioVersion(version: MockVersion): void {
  versions = [...versions.filter((current) => current.id !== version.id), version];
}

function importedTimeline(audio: components['schemas']['TrackAudioOut']): MockTimeline | undefined {
  const plan = versions.find(
    (version) => version.id === audio.plan_version_id && version.kind === 'plan',
  ) as MockPlanVersion | undefined;
  if (!plan) return undefined;
  const lyrics = versions.find(
    (version) => version.id === audio.lyrics_version_id && version.kind === 'lyrics',
  ) as MockLyricsVersion | undefined;
  const sections = plan.content.sections as unknown as components['schemas']['PlanSection'][];
  const lyricsSections = (lyrics?.content.sections ??
    []) as unknown as components['schemas']['LyricsSection'][];
  const perSection = Math.max(1, Math.floor(audio.duration_ms / Math.max(1, sections.length)));
  let cursor = 0;
  const sectionSpans: components['schemas']['SectionSpan'][] = [];
  const lineSpans: components['schemas']['LineSpan'][] = [];
  for (const [sectionIndex, section] of sections.entries()) {
    const start = cursor;
    const end =
      sectionIndex === sections.length - 1
        ? audio.duration_ms
        : Math.min(audio.duration_ms, start + perSection);
    sectionSpans.push({
      section_id: section.id,
      start_ms: start,
      end_ms: Math.max(start + 1, end),
    });
    const lines = (lyricsSections.find((item) => item.section_id === section.id)?.lines ??
      []) as components['schemas']['LyricLine'][];
    const lineDuration = Math.max(1, Math.floor((end - start) / Math.max(1, lines.length)));
    lines.forEach((_line, lineIndex) => {
      const lineStart = start + lineIndex * lineDuration;
      lineSpans.push({
        section_id: section.id,
        line_index: lineIndex,
        start_ms: lineStart,
        end_ms: Math.min(end, lineIndex === lines.length - 1 ? end : lineStart + lineDuration),
        words: [],
      });
    });
    cursor = end;
  }
  const number =
    listMockTimelines(audio.id).reduce((max, item) => Math.max(max, item.version_number), 0) + 1;
  return makeTimeline({
    id: `timeline_${audio.id}_${number}`,
    audio_version_id: audio.id,
    track_id: audio.track_id,
    version_number: number,
    origin: 'aligner',
    is_complete: true,
    is_current: false,
    content: { sections: sectionSpans, lines: lineSpans },
  });
}

function syncArtworkHolds(): void {
  const current = new Map<string, Map<'studio.track_artwork' | 'studio.project_artwork', number>>();
  for (const ref of trackArtwork.values()) {
    const holders = current.get(ref) ?? new Map();
    holders.set('studio.track_artwork', (holders.get('studio.track_artwork') ?? 0) + 1);
    current.set(ref, holders);
  }
  for (const ref of projectArtwork.values()) {
    const holders = current.get(ref) ?? new Map();
    holders.set('studio.project_artwork', (holders.get('studio.project_artwork') ?? 0) + 1);
    current.set(ref, holders);
  }
  for (const ref of lastArtworkRefs) {
    if (!current.has(ref)) setMockLibraryAssetHeld(ref, false);
  }
  for (const [ref, holders] of current) {
    setMockLibraryAssetHolders(
      ref,
      [...holders].map(([kind, count]) => ({ kind, count })),
    );
  }
  lastArtworkRefs = new Set(current.keys());
}

function artworkOut(
  assetRef: string | undefined,
  source: 'track' | 'project',
): components['schemas']['ArtworkOut'] | null {
  if (!assetRef) return null;
  const item = getMockLibraryAsset(assetRef);
  if (!item) return null;
  const width = item.media.original.width;
  const height = item.media.original.height;
  return {
    source,
    asset: { ...item.media, asset_ref: null },
    distribution_ready: width != null && height != null && Math.min(width, height) >= 3000,
  };
}

function resolvedTrack(track: MockTrack): MockTrack {
  const ownRef = trackArtwork.get(track.id);
  const projectRef = projectArtwork.get(track.library_project_id);
  return {
    ...track,
    artwork: artworkOut(ownRef ?? projectRef, ownRef ? 'track' : 'project'),
  };
}

function resolvedProject(profile: MockProjectProfile): MockProjectProfile {
  return {
    ...profile,
    artwork: artworkOut(projectArtwork.get(profile.library_project_id), 'project'),
  };
}

function artworkError(reason: string, item: ReturnType<typeof getMockLibraryAsset>) {
  return apiError(422, 'artwork_not_eligible', 'Artwork is not eligible.', {
    reason,
    width: item?.media.original.width ?? null,
    height: item?.media.original.height ?? null,
    content_type: item?.media.original.content_type ?? null,
    asset: item?.asset_ref ?? null,
  });
}

function artworkAssetError(assetRef: string) {
  const item = getMockLibraryAsset(assetRef);
  if (!item) return apiError(404, 'asset_not_found', 'Library asset not found.');
  if (assetRef.includes('derivative'))
    return apiError(422, 'asset_not_eligible', 'Library asset is a derivative.', {
      reason: 'derivative',
    });
  if (item.media.media_type !== 'image')
    return apiError(422, 'asset_not_eligible', 'Library asset is not an image.', {
      reason: 'media_kind_not_accepted',
    });
  if (item.source === 'output' && !item.job_id)
    return apiError(422, 'asset_not_eligible', 'Library image is not available.', {
      reason: 'job_not_available',
    });
  const { width, height, content_type } = item.media.original;
  // Keep this order aligned with src/studio/services/artwork_reader.py::artwork_issue.
  if (content_type !== 'image/jpeg' && content_type !== 'image/png')
    return artworkError('format_not_accepted', item);
  if (width == null || height == null) return artworkError('dimensions_unknown', item);
  if (width !== height) return artworkError('not_square', item);
  if (width < 800) return artworkError('too_small', item);
  return null;
}

function apiError(status: number, error: string, message: string, detail?: unknown) {
  return HttpResponse.json(
    { error, message, status_code: status, ...(detail === undefined ? {} : { detail }) },
    { status },
  );
}

function pagination(url: URL, defaultLimit = 30, maxLimit = 50) {
  const requested = Number(url.searchParams.get('limit'));
  const limit =
    Number.isInteger(requested) && requested > 0 ? Math.min(requested, maxLimit) : defaultLimit;
  const rawCursor = url.searchParams.get('cursor');
  const offset = rawCursor && /^\d+$/.test(rawCursor) ? Number(rawCursor) : 0;
  return { limit, offset };
}

function cursorPage<Item>(items: Item[], url: URL, defaultLimit = 30) {
  const { limit, offset } = pagination(url, defaultLimit);
  const pageItems = items.slice(offset, offset + limit);
  const hasMore = offset + pageItems.length < items.length;
  return makeCursorPage(pageItems, limit, hasMore, hasMore ? String(offset + limit) : null);
}

function diaryOrder(a: MockMemory, b: MockMemory): number {
  if (a.occurred_on !== b.occurred_on) {
    if (a.occurred_on === null) return 1;
    if (b.occurred_on === null) return -1;
    return b.occurred_on.localeCompare(a.occurred_on);
  }
  const created = b.created_at.localeCompare(a.created_at);
  return created || b.id.localeCompare(a.id);
}

function activeMemoryCount(artistId: string): number {
  return memories.filter((memory) => memory.artist_id === artistId && memory.status === 'active')
    .length;
}

function versionSummary(version: MockVersion): MockVersionSummary {
  return makeVersionSummary({
    id: version.id,
    kind: version.kind,
    version_number: version.version_number,
    parent_version_id: version.parent_version_id,
    based_on_plan_version_id: version.kind === 'lyrics' ? version.based_on_plan_version_id : null,
    origin: version.origin,
    schema_version: version.schema_version,
    content_hash: version.content_hash,
    created_at: version.created_at,
    is_current: version.is_current,
  });
}

const releaseDestinations = [
  'soundcloud',
  'bandcamp',
  'youtube',
  'tiktok',
  'suno',
  'spotify',
  'apple_music',
  'other',
  'offline',
] as const;
const releaseFields = [
  'destination',
  'label',
  'url',
  'released_on',
  'audio_version_id',
  'note',
] as const;

function releaseAudio(trackId: string, audioId: string | null) {
  const audio = audioId
    ? (audioByTrack.get(trackId) ?? []).find((item) => item.id === audioId)
    : null;
  return audio ? { id: audio.id, version_number: audio.version_number, label: audio.label } : null;
}

function releaseWithAudio(
  release: TrackRelease,
  trackId: string,
  audioId: string | null,
): TrackRelease {
  return { ...release, audio: releaseAudio(trackId, audioId) };
}

type ReleaseValues = {
  destination: components['schemas']['StudioReleaseDestination'];
  label: string | null;
  url: string | null;
  released_on: string | null;
  audio_version_id: string | null;
  note: string | null;
};

function normalizeReleaseValues(
  raw: unknown,
  previous?: ReleaseValues,
): ReleaseValues | HttpResponse<DefaultBodyType> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return apiError(400, 'invalid_request', 'Invalid request body.');
  const body = raw as Record<string, unknown>;
  if (
    Object.keys(body).some((key) => !releaseFields.includes(key as (typeof releaseFields)[number]))
  )
    return apiError(400, 'invalid_request', 'Unknown release field.');

  const value = (key: keyof ReleaseValues): unknown =>
    Object.hasOwn(body, key) ? body[key] : previous?.[key];
  const destination = value('destination');
  if (!releaseDestinations.includes(destination as (typeof releaseDestinations)[number]))
    return apiError(400, 'invalid_request', 'Invalid release destination.');

  const labelRaw = value('label');
  const urlRaw = value('url');
  const releasedRaw = value('released_on');
  const audioRaw = value('audio_version_id');
  const noteRaw = value('note');
  for (const [field, item, max] of [
    ['label', labelRaw, 80],
    ['url', urlRaw, 2048],
    ['note', noteRaw, 1000],
  ] as const) {
    if (item !== undefined && item !== null && typeof item !== 'string')
      return apiError(400, 'invalid_request', `Invalid ${field}.`);
    if (typeof item === 'string' && [...item].length > max)
      return apiError(400, 'invalid_request', `${field} is too long.`);
  }
  if (releasedRaw !== undefined && releasedRaw !== null) {
    const parsed =
      typeof releasedRaw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(releasedRaw)
        ? new Date(`${releasedRaw}T00:00:00Z`)
        : null;
    if (
      !parsed ||
      Number.isNaN(parsed.getTime()) ||
      parsed.toISOString().slice(0, 10) !== releasedRaw
    )
      return apiError(400, 'invalid_request', 'Invalid release date.');
  }
  if (audioRaw !== undefined && audioRaw !== null && typeof audioRaw !== 'string')
    return apiError(400, 'invalid_request', 'Invalid audio version id.');

  const label = typeof labelRaw === 'string' ? labelRaw.trim() || null : null;
  const url = typeof urlRaw === 'string' ? urlRaw : null;
  const note = typeof noteRaw === 'string' ? noteRaw.normalize('NFC').trim() || null : null;
  const date = typeof releasedRaw === 'string' ? releasedRaw : null;
  const audioId = typeof audioRaw === 'string' ? audioRaw : null;
  const result: ReleaseValues = {
    destination: destination as ReleaseValues['destination'],
    label,
    url,
    released_on: date,
    audio_version_id: audioId,
    note,
  };

  if (labelRaw !== undefined && labelRaw !== null && label === null)
    return apiError(422, 'release_invalid', 'The release label is invalid.', { field: 'label' });
  if (label && [...label].length > 80)
    return apiError(422, 'release_invalid', 'The release label is invalid.', { field: 'label' });
  if ((destination === 'other' || destination === 'offline') && !label)
    return apiError(422, 'release_invalid', 'A label is required for this destination.', {
      field: 'label',
    });
  if (destination === 'offline' && url !== null)
    return apiError(422, 'release_invalid', 'Offline releases cannot have a URL.', {
      field: 'url',
    });
  if (destination !== 'offline' && url === null)
    return apiError(422, 'release_invalid', 'A URL is required for this destination.', {
      field: 'url',
    });
  if (url !== null) {
    const blocked = [...url].some((character) => {
      const codePoint = character.codePointAt(0) ?? 0;
      return (
        /\s/u.test(character) ||
        codePoint <= 0x20 ||
        codePoint === 0x7f ||
        codePoint === 0x85 ||
        codePoint === 0x200e ||
        codePoint === 0x200f ||
        (codePoint >= 0x202a && codePoint <= 0x202e) ||
        (codePoint >= 0x2066 && codePoint <= 0x2069)
      );
    });
    try {
      const parsed = new URL(url);
      const authority = url.slice(url.indexOf('://') + 3).split(/[/?#]/, 1)[0] ?? '';
      if (
        blocked ||
        url.includes('#') ||
        parsed.protocol !== 'https:' ||
        !parsed.hostname ||
        parsed.username ||
        parsed.password ||
        authority.includes('@')
      )
        return apiError(422, 'release_url_invalid', 'The release URL must be a valid HTTPS URL.');
    } catch {
      return apiError(422, 'release_url_invalid', 'The release URL must be a valid HTTPS URL.');
    }
  }
  if (date !== null) {
    const today = new Date().toISOString().slice(0, 10);
    const maxDate = new Date(`${today}T00:00:00Z`);
    maxDate.setUTCDate(maxDate.getUTCDate() + 366);
    const max = maxDate.toISOString().slice(0, 10);
    if (date < '1950-01-01' || date > max)
      return apiError(422, 'release_invalid', 'The release date is out of range.', {
        field: 'released_on',
      });
  }
  return result;
}

function duplicateRelease(trackId: string, values: ReleaseValues, exceptId?: string): boolean {
  return (releasesByTrack.get(trackId) ?? []).some(
    (release) =>
      release.id !== exceptId &&
      release.destination === values.destination &&
      release.url !== null &&
      release.url === values.url,
  );
}

function trackDetail(track: MockTrack) {
  const currentAudio = (audioByTrack.get(track.id) ?? []).find((audio) => audio.is_current) ?? null;
  return makeTrackDetail({
    ...track,
    current_plan:
      (versions.find(
        (version) => version.id === track.current_plan_version_id && version.kind === 'plan',
      ) as MockPlanVersion | undefined) ?? null,
    current_lyrics:
      (versions.find(
        (version) => version.id === track.current_lyrics_version_id && version.kind === 'lyrics',
      ) as MockLyricsVersion | undefined) ?? null,
    current_audio_version_id: currentAudio?.id ?? null,
    current_audio: currentAudio,
  });
}

function pairCompatible(plan: MockPlanVersion, lyrics: MockLyricsVersion): boolean {
  const planSections = plan.content.sections as unknown as Array<{
    id: string;
    kind: string;
    instrumental: boolean;
  }>;
  const lyricsSections = lyrics.content.sections as unknown as Array<{
    section_id: string;
    lines: unknown[];
  }>;
  if (plan.content.instrumental && lyricsSections.some((section) => section.lines.length))
    return false;
  return lyricsSections.every((entry) => {
    const section = planSections.find((item) => item.id === entry.section_id);
    return !!section && !section.instrumental && section.kind !== 'instrumental';
  });
}

function mockImportDocuments(
  track: MockTrack,
  request: components['schemas']['SunoImportRequest'],
) {
  const currentPlan = versions.find(
    (version) => version.id === track.current_plan_version_id && version.kind === 'plan',
  ) as MockPlanVersion | undefined;
  const sections: components['schemas']['PlanSection'][] = [];
  const lyricSections: components['schemas']['LyricsSection'][] = [];
  const lines = (request.lyrics ?? '').replace(/\r\n?/g, '\n').split('\n');
  let currentSection: components['schemas']['PlanSection'] | undefined;
  let currentLines: components['schemas']['LyricLine'][] = [];
  const flush = () => {
    if (!currentSection) return;
    sections.push(currentSection);
    if (currentLines.length)
      lyricSections.push({ section_id: currentSection.id, lines: currentLines });
    currentSection = undefined;
    currentLines = [];
  };
  const kinds: Record<string, components['schemas']['StudioSectionKind']> = {
    intro: 'intro',
    verse: 'verse',
    'pre-chorus': 'pre_chorus',
    chorus: 'chorus',
    'post-chorus': 'post_chorus',
    hook: 'hook',
    bridge: 'bridge',
    build: 'build',
    drop: 'drop',
    breakdown: 'breakdown',
    instrumental: 'instrumental',
    interlude: 'interlude',
    outro: 'outro',
  };
  for (const line of lines) {
    const header = /^\[([^\]]+)\]$/.exec(line.trim());
    if (header) {
      flush();
      const name = header[1].split(':', 1)[0].trim();
      const kindName = name.toLowerCase().replace(/\s+\d+$/, '');
      currentSection = {
        id: `section_mock_${nextSectionId++}`,
        kind: kinds[kindName] ?? 'interlude',
        ...(kinds[kindName] ? {} : { label: name }),
        delivery: [],
        instrumental: false,
      };
    } else if (line.trim()) {
      if (!currentSection) {
        currentSection = {
          id: `section_mock_${nextSectionId++}`,
          kind: 'verse',
          delivery: [],
          instrumental: false,
        };
      }
      currentLines.push({ text: line.trim(), delivery: [] });
    }
  }
  flush();
  const style = (request.style ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const exclude = (request.exclude ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const plan: components['schemas']['PlanDocument'] = {
    title: request.title ?? currentPlan?.content.title ?? track.title,
    instrumental: request.instrumental ?? currentPlan?.content.instrumental ?? false,
    global_style: { tags: style, avoid: exclude },
    references: [],
    sections,
    suno:
      request.suno_options === undefined
        ? toWirePlanOptions(optionsFromPlan(currentPlan?.content.suno))
        : request.suno_options === null
          ? null
          : toWirePlanOptions(optionsFromPlan(request.suno_options)),
  };
  const lyrics: components['schemas']['LyricsDocument'] | null = lyricSections.length
    ? { language: request.language ?? 'en', sections: lyricSections }
    : null;
  return { plan, lyrics };
}

function mockHeaderWarnings(lyrics: string | null | undefined) {
  if (!lyrics) return [];
  const rows = lyrics.replace(/\r\n?/g, '\n').split('\n');
  const warningLine = rows.findIndex((row) => {
    const content = /^\[([^\]]+)\]$/u.exec(row.trim())?.[1];
    return (
      content !== undefined &&
      Array.from(content).length > 60 &&
      !content.includes(':') &&
      !content.includes('|') &&
      !/\s[-–—]\s/u.test(content)
    );
  });
  return warningLine < 0 ? [] : [{ code: 'section_header_as_descriptors', line: warningLine + 1 }];
}

function mockRenderedLyrics(
  plan: components['schemas']['PlanDocument'],
  lyrics: components['schemas']['LyricsDocument'] | null,
) {
  const sections = (plan.sections ?? []) as components['schemas']['PlanSection'][];
  const lyricSections = (lyrics?.sections ?? []) as components['schemas']['LyricsSection'][];
  return sections
    .map((section) => {
      const label = sectionDisplayName(section, sections);
      const entry = lyricSections.find((item) => item.section_id === section.id);
      const lines = (entry?.lines ?? []) as components['schemas']['LyricLine'][];
      return [`[${label}]`, ...lines.map((line) => line.text)].join('\n');
    })
    .join('\n\n');
}

export const studioHandlers = [
  http.get(`${BASE}/v1/studio/projects`, ({ request }) =>
    HttpResponse.json(cursorPage(profiles.map(resolvedProject), new URL(request.url))),
  ),
  http.get(`${BASE}/v1/studio/projects/:project_id`, ({ params }) => {
    const profile = profiles.find((item) => item.library_project_id === params.project_id);
    return profile
      ? HttpResponse.json(resolvedProject(profile))
      : apiError(404, 'not_found', 'Project not found.');
  }),
  http.put(`${BASE}/v1/studio/projects/:project_id`, async ({ params, request }) => {
    const id = String(params.project_id);
    const body = (await request.json()) as components['schemas']['ProjectProfilePut'];
    if (!libraryNames.has(id)) return apiError(404, 'not_found', 'Library project not found.');
    if (body.artist_id && !artists.some((artist) => artist.id === body.artist_id))
      return apiError(404, 'artist_not_found', 'Artist not found.');
    const old = profiles.find((item) => item.library_project_id === id);
    const profile = makeProjectProfile({
      ...old,
      library_project_id: id,
      name: libraryNames.get(id) ?? old?.name ?? 'Project',
      release_kind: body.release_kind,
      artist_id: body.artist_id ?? null,
      concept: body.concept ?? null,
      description: old?.description ?? null,
      track_count: tracks.filter((item) => item.library_project_id === id).length,
    });
    profiles = [...profiles.filter((item) => item.library_project_id !== id), profile];
    return HttpResponse.json(resolvedProject(profile));
  }),
  http.put(`${BASE}/v1/studio/projects/:project_id/artwork`, async ({ params, request }) => {
    const projectId = String(params.project_id);
    const profile = profiles.find((item) => item.library_project_id === projectId);
    if (!profile) return apiError(404, 'not_found', 'Project not found.');
    const body = (await request.json()) as components['schemas']['ArtworkPut'];
    if (typeof body.asset !== 'string') return apiError(400, 'invalid_request', 'Missing asset.');
    const failure = artworkAssetError(body.asset);
    if (failure) return failure;
    if (projectArtwork.get(projectId) !== body.asset) {
      projectArtwork.set(projectId, body.asset);
      syncArtworkHolds();
    }
    return HttpResponse.json(resolvedProject(profile));
  }),
  http.delete(`${BASE}/v1/studio/projects/:project_id/artwork`, ({ params }) => {
    const projectId = String(params.project_id);
    const profile = profiles.find((item) => item.library_project_id === projectId);
    if (!profile) return apiError(404, 'not_found', 'Project not found.');
    if (projectArtwork.has(projectId)) {
      projectArtwork.delete(projectId);
      syncArtworkHolds();
    }
    return HttpResponse.json(resolvedProject(profile));
  }),
  http.delete(`${BASE}/v1/studio/projects/:project_id`, ({ params }) => {
    if (!profiles.some((profile) => profile.library_project_id === params.project_id))
      return apiError(404, 'not_found', 'Project not found.');
    if (tracks.some((item) => item.library_project_id === params.project_id))
      return apiError(409, 'project_has_tracks', 'Project has tracks.');
    profiles = profiles.filter((item) => item.library_project_id !== params.project_id);
    return new HttpResponse(null, { status: 204 });
  }),
  http.get(`${BASE}/v1/studio/projects/:project_id/tracks`, ({ params }) => {
    if (!profiles.some((profile) => profile.library_project_id === params.project_id))
      return apiError(404, 'not_found', 'Project not found.');
    return HttpResponse.json(
      tracks
        .filter((item) => item.library_project_id === params.project_id)
        .sort((a, b) => a.position - b.position)
        .map(resolvedTrack),
    );
  }),
  http.post(`${BASE}/v1/studio/projects/:project_id/tracks`, async ({ params, request }) => {
    const id = String(params.project_id);
    if (!profiles.some((profile) => profile.library_project_id === id))
      return apiError(404, 'not_found', 'Project not found.');
    const body = (await request.json()) as { title: string };
    const existing = tracks.filter((item) => item.library_project_id === id);
    if (existing.length >= 64) return apiError(409, 'track_limit_reached', 'Track limit reached.');
    const item = makeTrack({
      id: `track_mock_${nextTrackId++}`,
      library_project_id: id,
      title: body.title,
      position: existing.length,
    });
    tracks.push(item);
    profiles = profiles.map((profile) =>
      profile.library_project_id === id
        ? { ...profile, track_count: existing.length + 1 }
        : profile,
    );
    return HttpResponse.json(resolvedTrack(item), { status: 201 });
  }),
  http.put(`${BASE}/v1/studio/projects/:project_id/tracks/order`, async ({ params, request }) => {
    if (!profiles.some((profile) => profile.library_project_id === params.project_id))
      return apiError(404, 'not_found', 'Project not found.');
    const body = (await request.json()) as { track_ids: string[] };
    const existing = tracks.filter((item) => item.library_project_id === params.project_id);
    if (
      body.track_ids.length !== existing.length ||
      new Set(body.track_ids).size !== existing.length ||
      body.track_ids.some((id) => !existing.some((item) => item.id === id))
    )
      return apiError(422, 'track_order_mismatch', 'Track order changed.');
    tracks = tracks.map((item) =>
      item.library_project_id === params.project_id
        ? { ...item, position: body.track_ids.indexOf(item.id) }
        : item,
    );
    return HttpResponse.json(
      tracks
        .filter((item) => item.library_project_id === params.project_id)
        .sort((a, b) => a.position - b.position),
    );
  }),
  http.get(`${BASE}/v1/studio/tracks/:track_id`, ({ params }) => {
    const item = tracks.find((track) => track.id === params.track_id);
    return item
      ? HttpResponse.json(trackDetail(resolvedTrack(item)))
      : apiError(404, 'not_found', 'Track not found.');
  }),
  http.put(`${BASE}/v1/studio/tracks/:track_id/artwork`, async ({ params, request }) => {
    const trackId = String(params.track_id);
    const track = tracks.find((item) => item.id === trackId);
    if (!track) return apiError(404, 'not_found', 'Track not found.');
    const body = (await request.json()) as components['schemas']['ArtworkPut'];
    if (typeof body.asset !== 'string') return apiError(400, 'invalid_request', 'Missing asset.');
    const failure = artworkAssetError(body.asset);
    if (failure) return failure;
    if (trackArtwork.get(trackId) !== body.asset) {
      trackArtwork.set(trackId, body.asset);
      syncArtworkHolds();
    }
    return HttpResponse.json(resolvedTrack(track));
  }),
  http.post(`${BASE}/v1/studio/audio/:audio_id/artwork/imports/suno`, ({ params }) => {
    const audioId = String(params.audio_id);
    const found = [...audioByTrack.entries()]
      .map(([trackId, audios]) => ({ trackId, audio: audios.find((item) => item.id === audioId) }))
      .find((entry) => entry.audio !== undefined);
    if (!found?.audio) return apiError(404, 'audio_version_not_found', 'Audio version not found.');
    if (found.audio.origin !== 'suno' || !found.audio.external)
      return apiError(409, 'audio_not_from_suno', 'Audio version is not from Suno.');

    const coverRef = found.audio.external.ref;
    if (coverRef.includes('nocover'))
      return apiError(422, 'suno_cover_unavailable', 'Suno song has no cover image.');
    if (coverRef.includes('ratelimit'))
      return HttpResponse.json(
        {
          error: 'suno_import_limit',
          message: 'Suno import limit reached.',
          status_code: 429,
        },
        {
          status: 429,
          headers: { 'Retry-After': '3600', 'Access-Control-Expose-Headers': 'Retry-After' },
        },
      );

    const width = coverRef.includes('wide')
      ? 1600
      : coverRef.includes('small')
        ? 640
        : coverRef.includes('huge')
          ? 3000
          : 1024;
    const height = coverRef.includes('wide') ? 1200 : width;
    const assetRef = `upload:${crypto.randomUUID()}`;
    const media = makeStandardImageMedia(assetRef.slice('upload:'.length), {
      original: {
        url: `/v1/content/uploads/${assetRef.slice('upload:'.length)}`,
        width,
        height,
        content_type: 'image/jpeg',
        size_bytes: 250_000,
      },
      variants: [
        {
          label: 'sm',
          width: 150,
          height: Math.round((150 * height) / width),
          url: `/v1/content/uploads/${assetRef.slice('upload:'.length)}_sm`,
        },
        {
          label: 'md',
          width: 512,
          height: Math.round((512 * height) / width),
          url: `/v1/content/uploads/${assetRef.slice('upload:'.length)}_md`,
        },
      ],
      asset_ref: assetRef,
    });
    registerMockLibraryAsset(
      makeLibraryAssetItem({
        asset_ref: assetRef,
        source: 'upload',
        media,
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        held: false,
        original_filename: 'suno-cover.jpg',
        display_filename: 'suno-cover.jpg',
        job_id: null,
        output_count: null,
        model: null,
        generation_type: null,
        available_actions: ['favorite', 'rename', 'download', 'delete'],
      }),
    );

    const failure = artworkAssetError(assetRef);
    if (failure) return failure;
    const track = tracks.find((item) => item.id === found.trackId);
    if (!track) return apiError(404, 'not_found', 'Track not found.');
    trackArtwork.set(found.trackId, assetRef);
    syncArtworkHolds();
    return HttpResponse.json(resolvedTrack(track));
  }),
  http.delete(`${BASE}/v1/studio/tracks/:track_id/artwork`, ({ params }) => {
    const trackId = String(params.track_id);
    const track = tracks.find((item) => item.id === trackId);
    if (!track) return apiError(404, 'not_found', 'Track not found.');
    if (trackArtwork.has(trackId)) {
      trackArtwork.delete(trackId);
      syncArtworkHolds();
    }
    return HttpResponse.json(resolvedTrack(track));
  }),
  http.post(`${BASE}/v1/studio/tracks/:track_id/suno-generations`, async ({ params, request }) => {
    const trackId = String(params.track_id);
    const track = tracks.find((item) => item.id === trackId);
    if (!track) return apiError(404, 'not_found', 'Track not found.');
    const idempotencyKey = request.headers.get('Idempotency-Key');
    if (!idempotencyKey)
      return apiError(400, 'idempotency_key_required', 'An idempotency key is required.');
    const body = (await request.json()) as components['schemas']['SunoGenerationCreate'];
    const serializedBody = JSON.stringify(body);
    const prior = sunoIdempotency.get(idempotencyKey);
    if (prior) {
      if (prior.trackId !== trackId || prior.body !== serializedBody)
        return apiError(
          409,
          'idempotency_conflict',
          'The idempotency key was used with another request.',
        );
      return HttpResponse.json(prior.generation, { status: 200 });
    }
    const plan = versions.find(
      (version) =>
        version.kind === 'plan' &&
        version.id === body.plan_version_id &&
        version.track_id === trackId,
    ) as MockPlanVersion | undefined;
    if (!plan) return apiError(409, 'plan_required', 'A current plan is required.');
    if (plan.content.title.toLowerCase().includes('too-long'))
      return HttpResponse.json(
        {
          error: 'suno_fields_over_limit',
          message: 'Suno fields exceed the limit.',
          status_code: 422,
          detail: { fields: ['style'] },
        },
        { status: 422 },
      );
    const lyrics = body.lyrics_version_id
      ? (versions.find(
          (version) =>
            version.kind === 'lyrics' &&
            version.id === body.lyrics_version_id &&
            version.track_id === trackId,
        ) as MockLyricsVersion | undefined)
      : undefined;
    if (body.lyrics_version_id && !lyrics)
      return apiError(404, 'not_found', 'Lyrics version not found.');
    if (lyrics && !pairCompatible(plan, lyrics))
      return apiError(
        409,
        'lyrics_incompatible_with_plan',
        'Lyrics are incompatible with the plan.',
      );
    const allGenerations = [...sunoGenerations.values()].flat();
    if (
      allGenerations.filter((item) => item.status === 'queued' || item.status === 'submitted')
        .length >= 3
    )
      return apiError(409, 'suno_generation_busy', 'Three Suno generations are already active.');
    const songCount = allGenerations
      .filter((item) => item.track_id === trackId)
      .reduce(
        (total, item) =>
          total + item.songs.length + (item.status === 'queued' && !item.songs.length ? 2 : 0),
        0,
      );
    if (songCount + 2 > 100)
      return HttpResponse.json(
        {
          error: 'suno_song_limit_reached',
          message: 'The track has reached its Suno song limit.',
          status_code: 409,
          detail: { limit: 100 },
        },
        { status: 409 },
      );
    const artistId = profiles.find(
      (profile) => profile.library_project_id === track.library_project_id,
    )?.artist_id;
    const artistVoiceId = artists.find((artist) => artist.id === artistId)?.suno_voice_id ?? null;
    const usesArtistVoice = body.voice_id === undefined && Boolean(artistVoiceId);
    const id = `suno_generation_mock_${String(nextSunoGenerationId++).padStart(3, '0')}`;
    const generation = makeSunoGeneration({
      id,
      track_id: trackId,
      status: 'queued',
      error_code: null,
      detail: null,
      plan_version_id: plan.id,
      lyrics_version_id: lyrics?.id ?? null,
      model: body.model ?? null,
      vocal_gender: body.vocal_gender ?? null,
      controls: body.controls
        ? {
            weirdness: body.controls.weirdness ?? null,
            style_influence: body.controls.style_influence ?? null,
            variety: body.controls.variety ?? null,
          }
        : null,
      voice_id: mockVoiceId(body, usesArtistVoice, artistVoiceId),
      voice_source: mockVoiceSource(body, usesArtistVoice),
      created_at: new Date().toISOString(),
      submitted_at: null,
      finished_at: null,
      songs: [],
    });
    storeSunoGeneration(generation);
    sunoIdempotency.set(idempotencyKey, { trackId, body: serializedBody, generation });
    return HttpResponse.json(generation, { status: 202 });
  }),
  http.get(`${BASE}/v1/studio/tracks/:track_id/suno-generations`, ({ params, request }) => {
    const trackId = String(params.track_id);
    if (!tracks.some((item) => item.id === trackId))
      return apiError(404, 'not_found', 'Track not found.');
    if (autoAdvanceSunoGenerations) {
      for (const generation of sunoGenerations.get(trackId) ?? []) {
        if (generation.status === 'queued') advanceSunoGeneration(generation.id, 'submitted');
        else if (
          generation.status === 'submitted' &&
          generation.songs.some((song) => song.status === 'pending')
        )
          advanceSunoGeneration(generation.id, 'streaming');
        else if (
          generation.status === 'submitted' &&
          generation.songs.some((song) => song.status === 'streaming')
        )
          advanceSunoGeneration(generation.id, 'complete');
      }
    }
    const items = [...(sunoGenerations.get(trackId) ?? [])].sort((a, b) =>
      b.created_at.localeCompare(a.created_at),
    );
    return HttpResponse.json(cursorPage(items, new URL(request.url), 20));
  }),
  http.get(`${BASE}/v1/studio/suno-generations/:generation_id`, ({ params }) => {
    if (autoAdvanceSunoGenerations) {
      const current = [...sunoGenerations.values()]
        .flat()
        .find((item) => item.id === params.generation_id);
      if (current?.status === 'queued') advanceSunoGeneration(current.id, 'submitted');
      else if (
        current?.status === 'submitted' &&
        current.songs.some((song) => song.status === 'pending')
      )
        advanceSunoGeneration(current.id, 'streaming');
      else if (
        current?.status === 'submitted' &&
        current.songs.some((song) => song.status === 'streaming')
      )
        advanceSunoGeneration(current.id, 'complete');
    }
    const generation = [...sunoGenerations.values()]
      .flat()
      .find((item) => item.id === params.generation_id);
    return generation
      ? HttpResponse.json(generation)
      : apiError(404, 'not_found', 'Suno generation not found.');
  }),
  http.delete(`${BASE}/v1/studio/suno-songs/:song_id`, ({ params }) => {
    for (const items of sunoGenerations.values()) {
      const generation = items.find((item) =>
        item.songs.some((song) => song.id === params.song_id),
      );
      if (!generation) continue;
      if (generation.status === 'queued' || generation.status === 'submitted')
        return apiError(
          409,
          'suno_song_pending',
          'A song cannot be dismissed while Suno is making it.',
        );
      storeSunoGeneration({
        ...generation,
        songs: generation.songs.filter((song) => song.id !== params.song_id),
      });
      return new HttpResponse(null, { status: 204 });
    }
    return apiError(404, 'not_found', 'Suno song not found.');
  }),
  http.post(`${BASE}/v1/studio/suno-songs/:song_id/keep`, async ({ params, request }) => {
    const songId = String(params.song_id);
    const generation = [...sunoGenerations.values()]
      .flat()
      .find((item) => item.songs.some((song) => song.id === songId));
    if (!generation) return apiError(404, 'not_found', 'Suno song not found.');
    const song = generation.songs.find((item) => item.id === songId)!;
    if (song.status !== 'complete')
      return apiError(409, 'suno_song_not_ready', 'A song must finish before it can be kept.');
    const body = (await request.json()) as components['schemas']['SunoSongKeepRequest'];
    const trackId = generation.track_id;
    const existing = audioByTrack.get(trackId) ?? [];
    const previous = existing.find(
      (audio) => audio.origin === 'suno' && audio.external?.ref === songId,
    );
    if (previous)
      return HttpResponse.json(makeSunoImportOut({ audio: previous, reused_asset: true }), {
        status: 200,
      });
    if (songId.includes('credit-') && !body.confirm_download_credit)
      return HttpResponse.json(
        {
          error: 'suno_download_requires_credit',
          message: 'Confirmation required.',
          status_code: 409,
          detail: { confirm_field: 'confirm_download_credit', download_credits_remaining: 4 },
        },
        { status: 409 },
      );
    if (songId.includes('processing-')) {
      const key = `${trackId}:${songId}`;
      const attempts = sunoAttempts.get(key) ?? 0;
      sunoAttempts.set(key, attempts + 1);
      if (attempts < 2)
        return HttpResponse.json(
          { error: 'suno_processing', message: 'Processing.', status_code: 409 },
          {
            status: 409,
            headers: { 'Retry-After': '1', 'Access-Control-Expose-Headers': 'Retry-After' },
          },
        );
    }
    if (existing.length >= 20)
      return apiError(409, 'audio_version_limit_reached', 'Audio version limit reached.');
    const number = nextAudioVersionByTrack.get(trackId) ?? 1;
    nextAudioVersionByTrack.set(trackId, number + 1);
    const audio = makeTrackAudio({
      id: `audio_mock_${String(nextAudioId++).padStart(3, '0')}`,
      track_id: trackId,
      version_number: number,
      origin: 'suno',
      external: { provider: 'suno', ref: songId },
      is_current: false,
    });
    audioByTrack.set(trackId, [...existing, audio]);
    storeSunoGeneration({
      ...generation,
      songs: generation.songs.map((item) =>
        item.id === songId ? { ...item, kept_audio_id: audio.id } : item,
      ),
    });
    return HttpResponse.json(makeSunoImportOut({ audio, reused_asset: false }), { status: 201 });
  }),
  http.get(`${BASE}/v1/studio/tracks/:track_id/versions`, ({ params, request }) => {
    const trackId = String(params.track_id);
    if (!tracks.some((track) => track.id === trackId))
      return apiError(404, 'not_found', 'Track not found.');
    const url = new URL(request.url);
    const kind = url.searchParams.get('kind');
    const items = versions
      .filter((version) => version.track_id === trackId && (!kind || version.kind === kind))
      .sort((a, b) => b.version_number - a.version_number)
      .map(versionSummary);
    return HttpResponse.json(cursorPage(items, url));
  }),
  http.post(`${BASE}/v1/studio/tracks/:track_id/versions`, async ({ params, request }) => {
    const trackId = String(params.track_id);
    if (!tracks.some((track) => track.id === trackId))
      return apiError(404, 'not_found', 'Track not found.');
    const body = (await request.json()) as
      components['schemas']['PlanVersionCreate'] | components['schemas']['LyricsVersionCreate'];
    if (
      body.kind === 'plan' &&
      body.content.instrumental &&
      body.content.suno?.vocal_gender != null
    )
      return HttpResponse.json(
        {
          error: 'document_invalid',
          message: 'An instrumental plan cannot set a singer.',
          status_code: 422,
          detail: {
            issues: [{ path: 'suno.vocal_gender', code: 'vocals_on_instrumental' }],
          },
        },
        { status: 422 },
      );
    const parentId = body.parent_version_id ?? null;
    const parent = parentId
      ? versions.find(
          (version) =>
            version.id === parentId && version.track_id === trackId && version.kind === body.kind,
        )
      : undefined;
    if (parentId && !parent)
      return apiError(404, 'parent_version_not_found', 'Parent version not found.');
    if (
      body.kind === 'lyrics' &&
      !versions.some(
        (version) =>
          version.id === body.based_on_plan_version_id &&
          version.track_id === trackId &&
          version.kind === 'plan',
      )
    )
      return apiError(404, 'plan_version_not_found', 'Plan version not found.');
    const basedOn = body.kind === 'lyrics' ? body.based_on_plan_version_id : null;
    const replay = versions.find(
      (version) =>
        version.track_id === trackId &&
        version.kind === body.kind &&
        version.parent_version_id === parentId &&
        (version.kind === 'lyrics' ? version.based_on_plan_version_id === basedOn : true) &&
        JSON.stringify(version.content) === JSON.stringify(body.content),
    );
    if (replay) {
      return HttpResponse.json({ version: replay, lyrics_detached: false });
    }
    if (parent && JSON.stringify(parent.content) === JSON.stringify(body.content))
      return apiError(409, 'version_unchanged', 'Content is unchanged.');

    const versionNumber =
      Math.max(
        0,
        ...versions
          .filter((version) => version.track_id === trackId && version.kind === body.kind)
          .map((version) => version.version_number),
      ) + 1;
    const id = `${body.kind}_mock_${String(nextVersionId++).padStart(3, '0')}`;
    const makeCurrent = body.make_current ?? true;
    let version: MockVersion;
    if (body.kind === 'plan') {
      version = makePlanVersion({
        id,
        track_id: trackId,
        version_number: versionNumber,
        parent_version_id: parentId,
        is_current: makeCurrent,
        content: body.content,
      });
    } else {
      version = makeLyricsVersion({
        id,
        track_id: trackId,
        version_number: versionNumber,
        parent_version_id: parentId,
        based_on_plan_version_id: body.based_on_plan_version_id,
        is_current: makeCurrent,
        content: body.content,
      });
    }
    if (makeCurrent) {
      const track = tracks.find((item) => item.id === trackId)!;
      const planId = version.kind === 'plan' ? version.id : track.current_plan_version_id;
      const lyricsId = version.kind === 'lyrics' ? version.id : track.current_lyrics_version_id;
      const plan =
        (versions.find((item) => item.id === planId && item.kind === 'plan') as
          MockPlanVersion | undefined) ?? (version.kind === 'plan' ? version : undefined);
      const lyrics =
        (versions.find((item) => item.id === lyricsId && item.kind === 'lyrics') as
          MockLyricsVersion | undefined) ?? (version.kind === 'lyrics' ? version : undefined);
      if (
        lyrics &&
        (!plan || !pairCompatible(plan as MockPlanVersion, lyrics as MockLyricsVersion))
      )
        return apiError(409, 'lyrics_incompatible_with_plan', 'Lyrics are incompatible.');
      tracks = tracks.map((item) =>
        item.id === trackId
          ? { ...item, current_plan_version_id: planId, current_lyrics_version_id: lyricsId }
          : item,
      );
      versions = versions.map((item) =>
        item.track_id !== trackId
          ? item
          : { ...item, is_current: item.id === planId || item.id === lyricsId },
      );
    }
    versions.push(version);
    return HttpResponse.json({ version, lyrics_detached: false }, { status: 201 });
  }),
  http.get(`${BASE}/v1/studio/versions/:version_id`, ({ params }) => {
    const version = versions.find((item) => item.id === params.version_id);
    return version ? HttpResponse.json(version) : apiError(404, 'not_found', 'Version not found.');
  }),
  http.delete(`${BASE}/v1/studio/versions/:version_id`, ({ params }) => {
    const version = versions.find((item) => item.id === params.version_id);
    if (!version) return apiError(404, 'not_found', 'Version not found.');
    if (version.is_current) return apiError(409, 'version_is_current', 'The version is current.');
    const children = versions.filter((item) => item.parent_version_id === version.id).length;
    if (children)
      return HttpResponse.json(
        {
          error: 'version_has_children',
          message: 'Version has children.',
          status_code: 409,
          detail: { count: children },
        },
        { status: 409 },
      );
    const lyricBases = versions.filter(
      (item) => item.kind === 'lyrics' && item.based_on_plan_version_id === version.id,
    ).length;
    if (lyricBases)
      return HttpResponse.json(
        {
          error: 'version_is_lyrics_base',
          message: 'Version is a lyrics base.',
          status_code: 409,
          detail: { count: lyricBases },
        },
        { status: 409 },
      );
    versions = versions.filter((item) => item.id !== version.id);
    return new HttpResponse(null, { status: 204 });
  }),
  http.post(`${BASE}/v1/studio/tracks/:track_id/imports/suno-song`, async ({ params, request }) => {
    const trackId = String(params.track_id);
    const track = tracks.find((item) => item.id === trackId);
    if (!track) return apiError(404, 'not_found', 'Track not found.');
    const body = (await request.json()) as components['schemas']['SunoSongImportRequest'];
    const existing = audioByTrack.get(trackId) ?? [];
    const previous = existing.find(
      (item) => item.origin === 'suno' && item.external?.ref === body.song_id,
    );
    if (previous)
      return HttpResponse.json(
        {
          audio: previous,
          documents: null,
          timing_status: 'skipped',
          timeline: null,
          timing_counts: null,
          reused_asset: true,
          documents_missing: false,
        },
        { status: 200 },
      );
    if (body.song_id.startsWith('credit-') && !body.confirm_download_credit)
      return HttpResponse.json(
        {
          error: 'suno_download_requires_credit',
          message: 'Confirmation required',
          status_code: 409,
          detail: { confirm_field: 'confirm_download_credit', download_credits_remaining: 4 },
        },
        { status: 409 },
      );
    if (body.song_id.includes('processing-')) {
      const key = `${trackId}:${body.song_id}`;
      const attempts = sunoAttempts.get(key) ?? 0;
      sunoAttempts.set(key, attempts + 1);
      if (attempts < 2)
        return HttpResponse.json(
          { error: 'suno_processing', message: 'Processing', status_code: 409 },
          {
            status: 409,
            headers: { 'Retry-After': '1', 'Access-Control-Expose-Headers': 'Retry-After' },
          },
        );
    }
    if (body.song_id.startsWith('nolyrics-') && body.documents === 'import')
      return apiError(422, 'suno_song_has_no_lyrics', 'No lyrics');
    if (existing.length >= 20)
      return apiError(409, 'audio_version_limit_reached', 'Audio version limit reached.');
    if (body.documents === 'current' && !track.current_plan_version_id)
      return apiError(409, 'plan_required', 'A current plan is required.');
    let planId = body.documents === 'none' ? null : track.current_plan_version_id;
    let lyricsId = body.documents === 'none' ? null : track.current_lyrics_version_id;
    if (body.documents === 'import') {
      const plan = makePlanVersion({
        id: `plan_mock_${nextVersionId++}`,
        track_id: trackId,
        version_number:
          versions.filter((item) => item.track_id === trackId && item.kind === 'plan').length + 1,
      });
      const lyrics = makeLyricsVersion({
        id: `lyrics_mock_${nextVersionId++}`,
        track_id: trackId,
        based_on_plan_version_id: plan.id,
        version_number:
          versions.filter((item) => item.track_id === trackId && item.kind === 'lyrics').length + 1,
      });
      versions.push(plan, lyrics);
      planId = plan.id;
      lyricsId = lyrics.id;
      tracks = tracks.map((item) =>
        item.id === trackId
          ? { ...item, current_plan_version_id: plan.id, current_lyrics_version_id: lyrics.id }
          : item,
      );
    }
    const number = nextAudioVersionByTrack.get(trackId) ?? 1;
    nextAudioVersionByTrack.set(trackId, number + 1);
    const withTiming = lyricsId !== null && body.timing !== false;
    const audio = makeTrackAudio({
      id: `audio_mock_${String(nextAudioId++).padStart(3, '0')}`,
      track_id: trackId,
      version_number: number,
      origin: 'suno',
      external: { provider: 'suno', ref: body.song_id },
      plan_version_id: planId,
      lyrics_version_id: lyricsId,
      timeline_count: withTiming ? 1 : 0,
    });
    audioByTrack.set(trackId, [...existing, audio]);
    const timeline = withTiming ? importedTimeline(audio) : undefined;
    if (timeline) addMockTimeline(timeline);
    const counts = withTiming ? { lines_timed: 4, lines_untimed: 0, words_dropped: 0 } : null;
    return HttpResponse.json(
      makeSunoImportOut({
        audio,
        timing_status: withTiming ? 'complete' : 'skipped',
        timing_counts: counts,
        timeline: timeline ? (({ content: _content, ...summary }) => summary)(timeline) : null,
        documents:
          body.documents === 'import'
            ? makeSunoImportResult({ dry_run: false, created: true })
            : null,
      }),
      { status: 201 },
    );
  }),
  http.post(`${BASE}/v1/studio/audio/:audio_id/timelines/imports/suno`, ({ params }) => {
    const audioId = String(params.audio_id);
    if (audioId.includes('timing-processing'))
      return HttpResponse.json(
        { error: 'suno_timing_processing', message: 'Processing', status_code: 409 },
        {
          status: 409,
          headers: { 'Retry-After': '30', 'Access-Control-Expose-Headers': 'Retry-After' },
        },
      );
    const trackId = [...audioByTrack].find(([, items]) =>
      items.some((item) => item.id === audioId),
    )?.[0];
    if (!trackId) return apiError(404, 'audio_version_not_found', 'Audio version not found.');
    const audio = updateMockTrackAudio(audioId, (item) => ({
      ...item,
      timeline_count: item.timeline_count + 1,
    }));
    if (!audio) return apiError(404, 'audio_version_not_found', 'Audio version not found.');
    const timeline = importedTimeline(audio);
    if (timeline) addMockTimeline(timeline);
    return HttpResponse.json(
      {
        timeline: timeline ? (({ content: _content, ...summary }) => summary)(timeline) : null,
        timing_counts: { lines_timed: 4, lines_untimed: 0, words_dropped: 0 },
      },
      { status: 201 },
    );
  }),
  http.get(`${BASE}/v1/studio/tracks/:track_id/audio`, ({ params, request }) => {
    const trackId = String(params.track_id);
    if (!tracks.some((track) => track.id === trackId))
      return apiError(404, 'not_found', 'Track not found.');
    const items = [...(audioByTrack.get(trackId) ?? [])].sort(
      (a, b) => b.version_number - a.version_number,
    );
    return HttpResponse.json(cursorPage(items, new URL(request.url)));
  }),
  http.get(`${BASE}/v1/studio/tracks/:track_id/releases`, ({ params }) => {
    const trackId = String(params.track_id);
    if (!tracks.some((track) => track.id === trackId))
      return apiError(404, 'not_found', 'Track not found.');
    const items = [...(releasesByTrack.get(trackId) ?? [])].sort(compareReleases);
    return HttpResponse.json({ items });
  }),
  http.post(`${BASE}/v1/studio/tracks/:track_id/releases`, async ({ params, request }) => {
    const trackId = String(params.track_id);
    if (!tracks.some((track) => track.id === trackId))
      return apiError(404, 'not_found', 'Track not found.');
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return apiError(400, 'invalid_request', 'Invalid request body.');
    }
    const normalized = normalizeReleaseValues(raw);
    if (normalized instanceof HttpResponse) return normalized;
    const current = releasesByTrack.get(trackId) ?? [];
    if (current.length >= 50)
      return apiError(
        409,
        'release_limit_reached',
        'The maximum number of releases for this track has been reached.',
        { limit: 50 },
      );
    if (
      normalized.audio_version_id &&
      !(audioByTrack.get(trackId) ?? []).some((audio) => audio.id === normalized.audio_version_id)
    )
      return apiError(422, 'audio_version_not_on_track', 'The audio version is not on this track.');
    if (duplicateRelease(trackId, normalized))
      return apiError(
        409,
        'release_already_exists',
        'A release with this destination and URL already exists for the track.',
      );
    const now = new Date().toISOString();
    const releaseId = `release_mock_${String(nextReleaseId++).padStart(3, '0')}`;
    const release = releaseWithAudio(
      {
        id: releaseId,
        track_id: trackId,
        destination: normalized.destination,
        label: normalized.label,
        url: normalized.url,
        released_on: normalized.released_on,
        audio: null,
        external_id: null,
        note: normalized.note,
        created_at: now,
        updated_at: now,
      },
      trackId,
      normalized.audio_version_id,
    );
    releasesByTrack.set(trackId, [...current, release].sort(compareReleases));
    return HttpResponse.json(release, { status: 201 });
  }),
  http.get(`${BASE}/v1/studio/releases/:release_id`, ({ params }) => {
    const release = [...releasesByTrack.values()]
      .flat()
      .find((item) => item.id === params.release_id);
    return release
      ? HttpResponse.json(release)
      : apiError(404, 'release_not_found', 'Track release not found.');
  }),
  http.patch(`${BASE}/v1/studio/releases/:release_id`, async ({ params, request }) => {
    const releaseId = String(params.release_id);
    const entry = [...releasesByTrack].find(([, items]) =>
      items.some((item) => item.id === releaseId),
    );
    if (!entry) return apiError(404, 'release_not_found', 'Track release not found.');
    const [trackId, current] = entry;
    const previous = current.find((item) => item.id === releaseId)!;
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return apiError(400, 'invalid_request', 'Invalid request body.');
    }
    const normalized = normalizeReleaseValues(raw, {
      destination: previous.destination,
      label: previous.label,
      url: previous.url,
      released_on: previous.released_on,
      audio_version_id: previous.audio?.id ?? null,
      note: previous.note,
    });
    if (normalized instanceof HttpResponse) return normalized;
    if (
      normalized.audio_version_id &&
      !(audioByTrack.get(trackId) ?? []).some((audio) => audio.id === normalized.audio_version_id)
    )
      return apiError(422, 'audio_version_not_on_track', 'The audio version is not on this track.');
    if (duplicateRelease(trackId, normalized, releaseId))
      return apiError(
        409,
        'release_already_exists',
        'A release with this destination and URL already exists for the track.',
      );
    const hasChanges = releaseFields.some((field) => Object.hasOwn(raw as object, field));
    if (!hasChanges) return HttpResponse.json(previous);
    const updated = releaseWithAudio(
      {
        ...previous,
        destination: normalized.destination,
        label: normalized.label,
        url: normalized.url,
        released_on: normalized.released_on,
        note: normalized.note,
        updated_at: new Date().toISOString(),
      },
      trackId,
      normalized.audio_version_id,
    );
    releasesByTrack.set(
      trackId,
      current.map((item) => (item.id === releaseId ? updated : item)).sort(compareReleases),
    );
    return HttpResponse.json(updated);
  }),
  http.delete(`${BASE}/v1/studio/releases/:release_id`, ({ params }) => {
    const releaseId = String(params.release_id);
    const entry = [...releasesByTrack].find(([, items]) =>
      items.some((item) => item.id === releaseId),
    );
    if (!entry) return apiError(404, 'release_not_found', 'Track release not found.');
    const [trackId, current] = entry;
    releasesByTrack.set(
      trackId,
      current.filter((item) => item.id !== releaseId),
    );
    return new HttpResponse(null, { status: 204 });
  }),
  http.post(`${BASE}/v1/studio/tracks/:track_id/audio`, async ({ params, request }) => {
    const trackId = String(params.track_id);
    const track = tracks.find((item) => item.id === trackId);
    if (!track) return apiError(404, 'not_found', 'Track not found.');
    const existing = audioByTrack.get(trackId) ?? [];
    if (existing.length >= 20)
      return HttpResponse.json(
        {
          error: 'audio_version_limit_reached',
          message: 'Audio version limit reached.',
          status_code: 409,
          detail: { limit: 20 },
        },
        { status: 409 },
      );
    const body = (await request.json()) as components['schemas']['TrackAudioCreate'];
    const number = nextAudioVersionByTrack.get(trackId) ?? 1;
    nextAudioVersionByTrack.set(trackId, number + 1);
    const uploadId = body.asset.replace(/^upload:/, '');
    const asset = makeAudioMediaObject(uploadId, 180_000, { asset_ref: body.asset });
    const audio = makeTrackAudio({
      id: `audio_mock_${String(nextAudioId++).padStart(3, '0')}`,
      track_id: trackId,
      version_number: number,
      label: body.label ?? null,
      asset,
      duration_ms: asset.original.duration_ms ?? 180_000,
      plan_version_id: body.plan_version_id ?? null,
      lyrics_version_id: body.lyrics_version_id ?? null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    audioByTrack.set(trackId, [...existing, audio]);
    return HttpResponse.json(audio, { status: 201 });
  }),
  http.patch(`${BASE}/v1/studio/audio/:audio_id`, async ({ params, request }) => {
    const audioId = String(params.audio_id);
    const trackId = [...audioByTrack].find(([, items]) =>
      items.some((item) => item.id === audioId),
    )?.[0];
    if (!trackId) return apiError(404, 'audio_version_not_found', 'Audio version not found.');
    const body = (await request.json()) as components['schemas']['TrackAudioPatch'];
    const items = audioByTrack.get(trackId)!;
    const index = items.findIndex((item) => item.id === audioId);
    const previous = items[index];
    const linkChanged =
      (body.plan_version_id !== undefined && body.plan_version_id !== previous.plan_version_id) ||
      (body.lyrics_version_id !== undefined &&
        body.lyrics_version_id !== previous.lyrics_version_id);
    if (linkChanged && previous.timeline_count > 0)
      return apiError(409, 'audio_has_timelines', 'Audio linked to a timeline cannot be changed.');
    const updated = {
      ...previous,
      ...body,
      updated_at: new Date().toISOString(),
    };
    items[index] = updated;
    return HttpResponse.json(updated);
  }),
  http.delete(`${BASE}/v1/studio/audio/:audio_id`, ({ params }) => {
    const audioId = String(params.audio_id);
    const trackId = [...audioByTrack].find(([, items]) =>
      items.some((item) => item.id === audioId),
    )?.[0];
    if (!trackId) return apiError(404, 'audio_version_not_found', 'Audio version not found.');
    const items = audioByTrack.get(trackId)!;
    const audio = items.find((item) => item.id === audioId)!;
    if ([...(releasesByTrack.get(trackId) ?? [])].some((release) => release.audio?.id === audioId))
      return apiError(409, 'audio_version_is_released', 'Audio version is named by a release.');
    if (audio.is_current)
      return apiError(409, 'audio_version_is_current', 'Audio version is current.');
    audioByTrack.set(
      trackId,
      items.filter((item) => item.id !== audioId),
    );
    return new HttpResponse(null, { status: 204 });
  }),
  http.put(`${BASE}/v1/studio/tracks/:track_id/current`, async ({ params, request }) => {
    const index = tracks.findIndex((track) => track.id === params.track_id);
    if (index < 0) return apiError(404, 'not_found', 'Track not found.');
    const body = (await request.json()) as components['schemas']['CurrentPut'];
    const track = tracks[index];
    if (body.audio_version_id !== undefined) {
      const audios = audioByTrack.get(track.id) ?? [];
      if (body.audio_version_id && !audios.some((audio) => audio.id === body.audio_version_id))
        return apiError(404, 'audio_version_not_found', 'Audio version not found.');
      audioByTrack.set(
        track.id,
        audios.map((audio) => ({ ...audio, is_current: audio.id === body.audio_version_id })),
      );
    }
    const planId = body.plan_version_id ?? track.current_plan_version_id;
    const lyricsId =
      body.lyrics_version_id === undefined
        ? track.current_lyrics_version_id
        : body.lyrics_version_id;
    const plan = versions.find((version) => version.id === planId && version.kind === 'plan');
    const lyrics = versions.find((version) => version.id === lyricsId && version.kind === 'lyrics');
    if (body.plan_version_id && !plan)
      return apiError(404, 'plan_version_not_found', 'Plan version not found.');
    if (lyricsId && !lyrics) return apiError(404, 'not_found', 'Lyrics version not found.');
    if (lyricsId && !planId) return apiError(409, 'plan_required', 'A plan is required.');
    if (lyrics && plan && !pairCompatible(plan as MockPlanVersion, lyrics as MockLyricsVersion))
      return apiError(409, 'lyrics_incompatible_with_plan', 'Lyrics are incompatible.');
    tracks[index] = {
      ...track,
      current_plan_version_id: planId,
      current_lyrics_version_id: lyricsId,
      current_audio_version_id:
        body.audio_version_id === undefined
          ? track.current_audio_version_id
          : body.audio_version_id,
    };
    versions = versions.map((version) =>
      version.track_id !== track.id
        ? version
        : { ...version, is_current: version.id === planId || version.id === lyricsId },
    );
    return HttpResponse.json(tracks[index]);
  }),
  http.get(`${BASE}/v1/studio/tracks/:track_id/exports/suno`, ({ params, request }) => {
    const track = tracks.find((item) => item.id === params.track_id);
    if (!track) return apiError(404, 'not_found', 'Track not found.');
    const url = new URL(request.url);
    const explicitPlan = url.searchParams.get('plan_version_id');
    const explicitLyrics = url.searchParams.get('lyrics_version_id');
    const planId = explicitPlan ?? track.current_plan_version_id;
    const plan = versions.find((version) => version.id === planId && version.kind === 'plan') as
      MockPlanVersion | undefined;
    if (!plan) return apiError(409, 'plan_required', 'A plan is required.');
    const lyricsId = explicitLyrics ?? (explicitPlan ? null : track.current_lyrics_version_id);
    const lyrics = versions.find(
      (version) => version.id === lyricsId && version.kind === 'lyrics',
    ) as MockLyricsVersion | undefined;
    if (lyrics && !pairCompatible(plan, lyrics))
      return apiError(409, 'lyrics_incompatible_with_plan', 'Lyrics are incompatible.');
    const styleTags = [
      ...(plan.content.global_style?.tags ?? []),
      ...(plan.content.tempo_bpm ? [`${plan.content.tempo_bpm} BPM`] : []),
    ];
    const style = styleTags.join(', ');
    const exclude = (plan.content.global_style?.avoid ?? []).join(', ');
    const renderedLyrics = mockRenderedLyrics(plan.content, lyrics?.content ?? null);
    const count = (text: string) => Array.from(text).length;
    return HttpResponse.json(
      makeSunoExport({
        plan_version_id: plan.id,
        lyrics_version_id: lyrics?.id ?? null,
        title: plan.content.title,
        style,
        exclude,
        lyrics: renderedLyrics,
        instrumental: plan.content.instrumental ?? false,
        options: toWirePlanOptions(optionsFromPlan(plan.content.suno)) as
          components['schemas']['SunoPlanOptionsOut'] | null,
        fields: {
          title: { length: count(plan.content.title), limit: null, within_limit: true },
          style: { length: count(style), limit: 1000, within_limit: count(style) <= 1000 },
          exclude: { length: count(exclude), limit: 1000, within_limit: count(exclude) <= 1000 },
          lyrics: {
            length: count(renderedLyrics),
            limit: 5000,
            within_limit: count(renderedLyrics) <= 5000,
          },
        },
      }),
    );
  }),
  http.post(`${BASE}/v1/studio/tracks/:track_id/imports/suno`, async ({ params, request }) => {
    const trackIndex = tracks.findIndex((item) => item.id === params.track_id);
    if (trackIndex < 0) return apiError(404, 'not_found', 'Track not found.');
    const track = tracks[trackIndex];
    const body = (await request.json()) as components['schemas']['SunoImportRequest'];
    const { plan, lyrics } = mockImportDocuments(track, body);
    const currentPlan = versions.find(
      (version) => version.id === track.current_plan_version_id && version.kind === 'plan',
    ) as MockPlanVersion | undefined;
    const currentLyrics = versions.find(
      (version) => version.id === track.current_lyrics_version_id && version.kind === 'lyrics',
    ) as MockLyricsVersion | undefined;
    const planUnchanged =
      !!currentPlan && JSON.stringify(currentPlan.content) === JSON.stringify(plan);
    const lyricsUnchanged =
      planUnchanged &&
      (lyrics === null
        ? currentLyrics === undefined
        : JSON.stringify(currentLyrics?.content) === JSON.stringify(lyrics));
    const resultBase = makeSunoImportResult({
      dry_run: body.dry_run ?? false,
      plan,
      lyrics,
      warnings: mockHeaderWarnings(body.lyrics),
      plan_unchanged: planUnchanged,
      lyrics_unchanged: lyricsUnchanged,
      created: !planUnchanged || !lyricsUnchanged,
    });
    if (body.dry_run) return HttpResponse.json(resultBase);
    if (planUnchanged && lyricsUnchanged)
      return HttpResponse.json({
        ...resultBase,
        plan_version: currentPlan ? versionSummary(currentPlan) : null,
        lyrics_version: currentLyrics ? versionSummary(currentLyrics) : null,
        created: false,
      });
    let planVersion = currentPlan;
    if (!planUnchanged) {
      const versionNumber =
        versions.filter((version) => version.track_id === track.id && version.kind === 'plan')
          .length + 1;
      planVersion = makePlanVersion({
        id: `plan_mock_${String(nextVersionId++).padStart(3, '0')}`,
        track_id: track.id,
        version_number: versionNumber,
        parent_version_id: track.current_plan_version_id,
        origin: 'import',
        is_current: true,
        content: plan,
      });
      versions = versions.map((version) =>
        version.track_id === track.id && version.kind === 'plan'
          ? { ...version, is_current: false }
          : version,
      );
      versions.push(planVersion);
    }
    let lyricsVersion: MockLyricsVersion | undefined;
    if (lyrics) {
      if (lyricsUnchanged && currentLyrics && planUnchanged) lyricsVersion = currentLyrics;
      else {
        const versionNumber =
          versions.filter((version) => version.track_id === track.id && version.kind === 'lyrics')
            .length + 1;
        lyricsVersion = makeLyricsVersion({
          id: `lyrics_mock_${String(nextVersionId++).padStart(3, '0')}`,
          track_id: track.id,
          version_number: versionNumber,
          parent_version_id: track.current_lyrics_version_id,
          based_on_plan_version_id: planVersion!.id,
          origin: 'import',
          is_current: true,
          content: lyrics,
        });
        versions = versions.map((version) =>
          version.track_id === track.id && version.kind === 'lyrics'
            ? { ...version, is_current: false }
            : version,
        );
        versions.push(lyricsVersion);
      }
    }
    const nextTrack = {
      ...track,
      current_plan_version_id: planVersion?.id ?? track.current_plan_version_id,
      current_lyrics_version_id: lyricsVersion?.id ?? null,
    };
    tracks[trackIndex] = nextTrack;
    return HttpResponse.json(
      {
        ...resultBase,
        dry_run: false,
        plan_version: planVersion ? versionSummary(planVersion) : null,
        lyrics_version: lyricsVersion ? versionSummary(lyricsVersion) : null,
        created: true,
      },
      { status: 201 },
    );
  }),
  http.patch(`${BASE}/v1/studio/tracks/:track_id`, async ({ params, request }) => {
    const body = (await request.json()) as components['schemas']['TrackPatch'];
    const index = tracks.findIndex((item) => item.id === params.track_id);
    if (index < 0) return apiError(404, 'not_found', 'Track not found.');
    const issues: Array<{ path: string; code: string }> = [];
    const patch: Partial<MockTrack> = {};
    if (body.title !== undefined) patch.title = body.title;
    if (body.caption !== undefined) {
      const normalized = typeof body.caption === 'string' ? normalizeText(body.caption) : null;
      if (normalized?.includes('\u0000'))
        issues.push({ path: 'caption', code: 'invalid_character' });
      if (normalized && codePointLength(normalized) > STUDIO_LIMITS.trackCaption)
        issues.push({ path: 'caption', code: 'too_long_after_normalization' });
      patch.caption = normalized || null;
    }
    if (body.story !== undefined) {
      const normalized = normalizeBlock(body.story);
      if (normalized?.includes('\u0000')) issues.push({ path: 'story', code: 'invalid_character' });
      if (normalized && codePointLength(normalized) > STUDIO_LIMITS.trackStory)
        issues.push({ path: 'story', code: 'too_long_after_normalization' });
      patch.story = normalized;
    }
    if (issues.length)
      return apiError(422, 'document_invalid', 'Release text is invalid.', { issues });
    tracks[index] = { ...tracks[index], ...patch, updated_at: new Date().toISOString() };
    return HttpResponse.json(resolvedTrack(tracks[index]));
  }),
  http.delete(`${BASE}/v1/studio/tracks/:track_id`, ({ params }) => {
    const item = tracks.find((track) => track.id === params.track_id);
    if (!item) return apiError(404, 'not_found', 'Track not found.');
    if (
      (sunoGenerations.get(String(params.track_id)) ?? []).some(
        (generation) => generation.status === 'queued' || generation.status === 'submitted',
      )
    )
      return apiError(
        409,
        'suno_generation_in_progress',
        'Suno is still making songs for this track.',
      );
    tracks = tracks.filter((track) => track.id !== params.track_id);
    releasesByTrack.delete(String(params.track_id));
    if (item)
      profiles = profiles.map((profile) =>
        profile.library_project_id === item.library_project_id
          ? { ...profile, track_count: Math.max(0, profile.track_count - 1) }
          : profile,
      );
    return new HttpResponse(null, { status: 204 });
  }),
  http.get(`${BASE}/v1/studio/artists`, ({ request }) => {
    const url = new URL(request.url);
    const { limit } = pagination(url, 30);
    return HttpResponse.json(cursorPage(artists, url, limit));
  }),

  http.post(`${BASE}/v1/studio/artists`, async ({ request }) => {
    const body = (await request.json()) as ArtistCreate;
    if (body.performer_cast_member_id && !getMockCastMember(body.performer_cast_member_id))
      return apiError(404, 'cast_member_not_found', 'Cast member not found.');
    if (artists.length >= 50) {
      return apiError(409, 'artist_limit_reached', 'The artist limit has been reached.');
    }
    if (artists.some((artist) => artist.name.toLowerCase() === body.name.trim().toLowerCase())) {
      return apiError(409, 'artist_name_conflict', 'An artist with this name already exists.');
    }
    const now = new Date().toISOString();
    const artist = makeArtist({
      ...body,
      id: `00000000-0000-4000-8002-${String(nextArtistId++).padStart(12, '0')}`,
      name: body.name,
      persona: body.persona ?? null,
      voice_notes: body.voice_notes ?? null,
      default_language: body.default_language ?? null,
      aesthetic_references: body.aesthetic_references ?? [],
      style_tags: body.style_tags ?? [],
      global_avoid: body.global_avoid ?? [],
      created_at: now,
      updated_at: now,
    });
    artists.push(artist);
    setMockCastMemberPerformer(artist);
    return HttpResponse.json(artist, { status: 201 });
  }),

  http.get(`${BASE}/v1/studio/artists/:artist_id`, ({ params }) => {
    const artist = artists.find((item) => item.id === params.artist_id);
    return artist
      ? HttpResponse.json(artist)
      : apiError(404, 'artist_not_found', 'Artist not found.');
  }),

  http.patch(`${BASE}/v1/studio/artists/:artist_id`, async ({ params, request }) => {
    const index = artists.findIndex((item) => item.id === params.artist_id);
    if (index < 0) return apiError(404, 'artist_not_found', 'Artist not found.');
    const patch = (await request.json()) as ArtistPatch;
    if (patch.performer_cast_member_id && !getMockCastMember(patch.performer_cast_member_id))
      return apiError(404, 'cast_member_not_found', 'Cast member not found.');
    if (
      patch.suno_voice_id !== undefined &&
      patch.suno_voice_id !== null &&
      !/^[A-Za-z0-9-]{1,64}$/.test(patch.suno_voice_id)
    ) {
      return apiError(400, 'invalid_artist_voice_id', 'Invalid Suno voice id.');
    }
    if (
      patch.name !== undefined &&
      artists.some(
        (artist) =>
          artist.id !== params.artist_id &&
          artist.name.toLowerCase() === patch.name!.trim().toLowerCase(),
      )
    ) {
      return apiError(409, 'artist_name_conflict', 'An artist with this name already exists.');
    }
    artists[index] = { ...artists[index], ...patch, updated_at: new Date().toISOString() };
    setMockCastMemberPerformer(artists[index]);
    return HttpResponse.json(artists[index]);
  }),

  http.delete(`${BASE}/v1/studio/artists/:artist_id`, ({ params }) => {
    const index = artists.findIndex((item) => item.id === params.artist_id);
    if (index < 0) return apiError(404, 'artist_not_found', 'Artist not found.');
    setMockCastPerformer(String(params.artist_id), null);
    artists.splice(index, 1);
    memories = memories.filter((memory) => memory.artist_id !== params.artist_id);
    return new HttpResponse(null, { status: 204 });
  }),

  http.get(`${BASE}/v1/studio/artists/:artist_id/memories`, ({ params, request }) => {
    const artistId = params.artist_id as string;
    if (!artists.some((artist) => artist.id === artistId)) {
      return apiError(404, 'artist_not_found', 'Artist not found.');
    }
    const url = new URL(request.url);
    const status = url.searchParams.get('status') ?? 'active';
    const items = memories
      .filter((memory) => memory.artist_id === artistId && memory.status === status)
      .sort(diaryOrder);
    return HttpResponse.json(cursorPage(items, url));
  }),

  http.post(`${BASE}/v1/studio/artists/:artist_id/memories`, async ({ params, request }) => {
    const artistId = params.artist_id as string;
    if (!artists.some((artist) => artist.id === artistId)) {
      return apiError(404, 'artist_not_found', 'Artist not found.');
    }
    if (activeMemoryCount(artistId) >= 200) {
      return apiError(409, 'memory_limit_reached', 'The active memory limit has been reached.');
    }
    const body = (await request.json()) as MemoryCreate;
    if (body.from_draft_id) {
      const draft = getMockMemoryDraft(body.from_draft_id);
      let issueCode = '';
      if (!draft) issueCode = 'draft_not_found';
      else if (draft.status !== 'complete') issueCode = 'draft_not_complete';
      else if (getMockChat(draft.chat_id)?.artist_id !== artistId) issueCode = 'draft_other_artist';
      if (issueCode) {
        return HttpResponse.json(
          {
            error: 'document_invalid',
            message: 'The memory draft cannot be linked.',
            status_code: 422,
            detail: { issues: [{ path: 'from_draft_id', code: issueCode }] },
          },
          { status: 422 },
        );
      }
    }
    const now = new Date().toISOString();
    const memory = makeMemory({
      ...body,
      id: `memory_mock_${String(nextMemoryId++).padStart(3, '0')}`,
      artist_id: artistId,
      occurred_on: body.occurred_on ?? null,
      themes: body.themes ?? [],
      imagery: body.imagery ?? [],
      salience: body.salience ?? 3,
      status: 'active',
      origin: body.from_draft_id ? 'chat' : 'user',
      created_at: now,
      updated_at: now,
    });
    memories.push(memory);
    return HttpResponse.json(memory, { status: 201 });
  }),

  http.get(`${BASE}/v1/studio/memories/:memory_id`, ({ params }) => {
    const memory = memories.find((item) => item.id === params.memory_id);
    return memory
      ? HttpResponse.json(memory)
      : apiError(404, 'memory_not_found', 'Memory not found.');
  }),

  http.patch(`${BASE}/v1/studio/memories/:memory_id`, async ({ params, request }) => {
    const index = memories.findIndex((item) => item.id === params.memory_id);
    if (index < 0) return apiError(404, 'memory_not_found', 'Memory not found.');
    const patch = (await request.json()) as MemoryPatch;
    const memory = memories[index];
    if (
      patch.status === 'active' &&
      memory.status === 'archived' &&
      activeMemoryCount(memory.artist_id) >= 200
    ) {
      return apiError(409, 'memory_limit_reached', 'The active memory limit has been reached.');
    }
    memories[index] = { ...memory, ...patch, updated_at: new Date().toISOString() };
    return HttpResponse.json(memories[index]);
  }),

  http.delete(`${BASE}/v1/studio/memories/:memory_id`, ({ params }) => {
    const index = memories.findIndex((item) => item.id === params.memory_id);
    if (index < 0) return apiError(404, 'memory_not_found', 'Memory not found.');
    memories.splice(index, 1);
    return new HttpResponse(null, { status: 204 });
  }),
];
