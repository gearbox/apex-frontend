import { expect, type Page } from '@playwright/test';
import { jsonRoute } from '../helpers/api';
import { stubStudio } from './studio-fixture';

type SongDetailFixture =
  Record<string, unknown> | { status: number; body: Record<string, unknown> };

export const account = (allowed: boolean, canUseVoices = true, advancedControls = true) => ({
  plan_name: 'Premier',
  credits_remaining: 12,
  download_credits_remaining: 4,
  monthly_limit: 250,
  allowed_models: ['V5', 'v6-wild'],
  can: {
    generate_custom: allowed,
    advanced_controls: advancedControls,
    voices: canUseVoices,
    download: true,
  },
});

export async function createTrack(page: Page) {
  await page.goto('/app/studio/new');
  await page.getByLabel('Project name').fill('Suno generation');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\/app\/studio\/p1$/);
  const input = page.locator('#new-track-desktop, #new-track-mobile').filter({ visible: true });
  await input.fill('Track one');
  await input.press('Enter');
  await page
    .getByRole('link', { name: /Track one/ })
    .filter({ visible: true })
    .click();
  await expect(page).toHaveURL(/\/app\/studio\/p1\/tracks\/t1$/);
}

export async function addPlan(page: Page, singer?: 'male' | 'female') {
  await page.getByRole('link', { name: 'Paste from Suno' }).first().click();
  await page.getByLabel('Style of Music').fill('dream pop');
  await page.getByLabel('Lyrics').fill('[Verse]\nA line of lyrics');
  if (singer) {
    await page.getByRole('radio', { name: 'Use these options' }).click();
    await page.getByRole('radio', { name: singer === 'female' ? 'Female' : 'Male' }).click();
  }
  await page.getByRole('button', { name: 'Preview' }).click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('New plan v1 and lyrics v1')).toBeVisible();
}

export type FixtureSong = {
  id: string;
  generation_id: string;
  position: number;
  status: 'pending' | 'streaming' | 'complete' | 'error';
  title: string;
  duration_ms: number | null;
  image_url: string | null;
  song_url: string | null;
  stream_url: string | null;
  kept_audio_id: string | null;
};
export type FixtureGeneration = {
  id: string;
  track_id: string;
  status: 'queued' | 'submitted' | 'succeeded' | 'failed';
  error_code: string | null;
  detail: null;
  plan_version_id: string | null;
  lyrics_version_id: string | null;
  model: string | null;
  vocal_gender: string | null;
  controls: {
    weirdness: number | null;
    style_influence: number | null;
    variety: number | null;
  } | null;
  voice_id: string | null;
  voice_source: 'none' | 'artist' | 'request';
  created_at: string;
  submitted_at: string | null;
  finished_at: string | null;
  songs: FixtureSong[];
};

export function fixtureSong(
  id: string,
  title: string,
  status: FixtureSong['status'] = 'complete',
  stream = false,
): FixtureSong {
  return {
    id,
    generation_id: 'generation-1',
    position: 0,
    status,
    title,
    duration_ms: 30_000,
    image_url: null,
    song_url: `https://suno.com/song/${id}`,
    stream_url: stream ? `/v1/content/suno-songs/${id}` : null,
    kept_audio_id: null,
  };
}

export function fixtureGeneration(overrides: Partial<FixtureGeneration> = {}): FixtureGeneration {
  const id = overrides.id ?? 'generation-1';
  return {
    id,
    track_id: 't1',
    status: 'succeeded',
    error_code: null,
    detail: null,
    plan_version_id: null,
    lyrics_version_id: null,
    model: null,
    vocal_gender: null,
    controls: null,
    voice_id: null,
    voice_source: 'none',
    created_at: '2026-12-01T10:00:00Z',
    submitted_at: '2026-12-01T10:00:01Z',
    finished_at: '2026-12-01T10:00:10Z',
    songs: [
      fixtureSong(`${id}-song-1`, 'Generated song one'),
      fixtureSong(`${id}-song-2`, 'Generated song two'),
    ],
    ...overrides,
  };
}

export function fixtureAudio(id = 'suno-audio') {
  return {
    id,
    track_id: 't1',
    version_number: 1,
    label: null,
    origin: 'suno',
    external: { provider: 'suno', ref: 'generation-1-song-1' },
    asset: {
      media_type: 'audio',
      original: {
        url: `/v1/content/uploads/${id}`,
        width: null,
        height: null,
        content_type: 'audio/wav',
        size_bytes: 100,
        duration_ms: 30_000,
      },
      variants: [],
      asset_ref: `upload:${id}`,
    },
    duration_ms: 30_000,
    plan_version_id: null,
    lyrics_version_id: null,
    is_current: false,
    current_timeline_id: null,
    timeline_count: 0,
    timeline_complete: null,
    storyboard_count: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

function keepResult(audio: ReturnType<typeof fixtureAudio>) {
  return {
    audio,
    documents: null,
    timing_status: 'skipped',
    timeline: null,
    timing_counts: null,
    reused_asset: false,
    documents_missing: false,
  };
}

function creditRequired() {
  return {
    status: 409,
    data: {
      error: 'suno_download_requires_credit',
      message: 'Credit required',
      status_code: 409,
      detail: { confirm_field: 'confirm_download_credit', download_credits_remaining: 4 },
    },
  };
}

/** A fake server whose generations and audio lists reflect keeps, as the real one does. */
export function keepAwareFixture(
  initial: FixtureGeneration[],
  options: { requireCredit?: boolean } = {},
) {
  let generations = initial;
  const audios: ReturnType<typeof fixtureAudio>[] = [];
  const keepBodies: Array<{ songId: string; body: Record<string, unknown> }> = [];
  return {
    audios: () => audios,
    generations: () => generations,
    setGenerations: (next: FixtureGeneration[]) => {
      generations = next;
    },
    keepBodies,
    keep: (songId: string, body: Record<string, unknown>) => {
      keepBodies.push({ songId, body });
      if (options.requireCredit && !body.confirm_download_credit) return creditRequired();
      const audio = { ...fixtureAudio(), external: { provider: 'suno', ref: songId } };
      audios.push(audio);
      generations = generations.map((generation) => ({
        ...generation,
        songs: generation.songs.map((song) =>
          song.id === songId ? { ...song, kept_audio_id: audio.id } : song,
        ),
      }));
      return { status: 201, data: keepResult(audio) };
    },
  };
}

export type FixtureVoice = {
  id: string;
  name: string;
  image_url: string | null;
  is_owned: boolean;
};

export async function configureSuno(
  page: Page,
  options: {
    canGenerate?: boolean;
    accountMissing?: boolean;
    advancedControls?: boolean;
    generations?: () => FixtureGeneration[];
    audios?: () => ReturnType<typeof fixtureAudio>[];
    submit?: (body: Record<string, unknown>) => { data: unknown; status?: number };
    keep?: (songId: string, body: Record<string, unknown>) => { data: unknown; status?: number };
    dismiss?: (songId: string) => void;
    songs?: () => Array<Record<string, unknown>>;
    songDetails?: Record<string, SongDetailFixture>;
    importSong?: (body: Record<string, unknown>) => { data: unknown; status?: number };
    voices?: { own?: FixtureVoice[]; loved?: FixtureVoice[]; canUseVoices?: boolean };
  } = {},
) {
  const canGenerate = options.canGenerate ?? true;
  const canUseVoices = options.voices?.canUseVoices ?? true;
  const advancedControls = options.advancedControls ?? true;
  await page.route('**/v1/integrations/suno', (route) =>
    jsonRoute({
      connected: true,
      status: 'active',
      scopes: 'library:read download',
      connected_at: '2026-11-01T00:00:00Z',
      can_generate: canGenerate,
    })(route),
  );
  await page.route('**/v1/integrations/suno/account', (route) =>
    options.accountMissing
      ? jsonRoute({ error: 'not_found', message: 'Not found', status_code: 404 }, 404)(route)
      : jsonRoute(account(canGenerate, canUseVoices, advancedControls))(route),
  );
  await page.route('**/v1/integrations/suno/voices**', async (route) => {
    const url = new URL(route.request().url());
    const collection = url.searchParams.get('collection') ?? 'own';
    const items =
      collection === 'loved'
        ? (options.voices?.loved ?? [])
        : (options.voices?.own ?? [
            { id: 'voice-1', name: 'Nightglass', image_url: null, is_owned: true },
          ]);
    const query = url.searchParams.get('query')?.toLocaleLowerCase();
    const filtered = query
      ? items.filter(
          (voice) =>
            voice.id.toLocaleLowerCase() === query ||
            voice.name.toLocaleLowerCase().includes(query),
        )
      : items;
    const cursor = url.searchParams.get('cursor');
    const start = cursor === null ? 0 : Number(cursor);
    if (!Number.isInteger(start) || start < 0 || (cursor !== null && start >= filtered.length)) {
      return jsonRoute(
        { error: 'invalid_cursor', message: 'Invalid cursor', status_code: 400 },
        400,
      )(route);
    }
    const pageItems = filtered.slice(start, start + 20);
    return jsonRoute({
      items: pageItems,
      next_cursor: start + 20 < filtered.length ? String(start + 20) : null,
    })(route);
  });
  await page.route('**/v1/integrations/suno/songs**', (route) => {
    if (new URL(route.request().url()).pathname !== '/v1/integrations/suno/songs')
      return route.fallback();
    return jsonRoute({ items: options.songs?.() ?? [], next_cursor: null })(route);
  });
  await page.route('**/v1/integrations/suno/songs/*', (route) => {
    const songId = new URL(route.request().url()).pathname.split('/').at(-1) ?? '';
    const fixture = options.songDetails?.[songId];
    if (!fixture)
      return jsonRoute(
        { error: 'suno_song_not_found', message: 'Song not found', status_code: 404 },
        404,
      )(route);
    const response = fixture as { status?: number; body?: Record<string, unknown> };
    const wrapped = typeof response.status === 'number' && response.body !== undefined;
    return jsonRoute(wrapped ? response.body : fixture, wrapped ? response.status : 200)(route);
  });
  await page.route('**/v1/studio/tracks/t1/audio**', (route) =>
    jsonRoute({ items: options.audios?.() ?? [], limit: 30, has_more: false, next_cursor: null })(
      route,
    ),
  );
  await page.route('**/v1/studio/tracks/t1/suno-generations**', async (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      const result = options.submit?.(body) ?? {
        data: fixtureGeneration({
          status: 'queued',
          songs: [],
          controls:
            typeof body.controls === 'object' && body.controls !== null
              ? {
                  weirdness:
                    typeof (body.controls as Record<string, unknown>).weirdness === 'number'
                      ? ((body.controls as Record<string, unknown>).weirdness as number)
                      : null,
                  style_influence:
                    typeof (body.controls as Record<string, unknown>).style_influence === 'number'
                      ? ((body.controls as Record<string, unknown>).style_influence as number)
                      : null,
                  variety:
                    typeof (body.controls as Record<string, unknown>).variety === 'number'
                      ? ((body.controls as Record<string, unknown>).variety as number)
                      : null,
                }
              : null,
        }),
        status: 202,
      };
      return jsonRoute(result.data, result.status ?? 202)(route);
    }
    const cursor = new URL(route.request().url()).searchParams.get('cursor');
    return jsonRoute({
      items: cursor ? [] : (options.generations?.() ?? []),
      limit: 20,
      has_more: false,
      next_cursor: null,
    })(route);
  });
  await page.route('**/v1/studio/suno-songs/*/keep', async (route) => {
    const songId = new URL(route.request().url()).pathname.split('/').at(-2) ?? '';
    const body = route.request().postDataJSON() as Record<string, unknown>;
    const result = options.keep?.(songId, body) ?? {
      data: {
        audio: fixtureAudio(),
        documents: null,
        timing_status: 'skipped',
        timeline: null,
        timing_counts: null,
        reused_asset: false,
        documents_missing: false,
      },
      status: 201,
    };
    return jsonRoute(result.data, result.status ?? 201)(route);
  });
  await page.route('**/v1/studio/suno-songs/*', async (route) => {
    if (route.request().method() !== 'DELETE') return route.fallback();
    const songId = new URL(route.request().url()).pathname.split('/').at(-1) ?? '';
    options.dismiss?.(songId);
    return route.fulfill({ status: 204 });
  });
  await page.route('**/v1/studio/tracks/t1/imports/suno-song', async (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    const result = options.importSong?.(body) ?? {
      data: {
        audio: fixtureAudio('imported-suno-audio'),
        documents: null,
        timing_status: 'skipped',
        timeline: null,
        timing_counts: null,
        reused_asset: false,
        documents_missing: false,
      },
      status: 201,
    };
    return jsonRoute(result.data, result.status ?? 201)(route);
  });
}

export async function prepareTrack(
  page: Page,
  options: Parameters<typeof configureSuno>[1] & { initialPlanSinger?: 'male' | 'female' } = {},
) {
  await stubStudio(page, true, true);
  await page.route('**/v1/studio/projects/p1', (route) =>
    route.request().method() === 'GET'
      ? jsonRoute({
          library_project_id: 'p1',
          name: 'Suno generation',
          release_kind: 'single',
          artist_id: 'artist-1',
          concept: null,
          track_count: 1,
          created_at: '2026-12-01T00:00:00Z',
          updated_at: '2026-12-01T00:00:00Z',
        })(route)
      : route.fallback(),
  );
  await page.route(
    '**/v1/studio/artists/artist-1',
    jsonRoute({
      id: 'artist-1',
      name: 'Fixture artist',
      persona: null,
      voice_notes: null,
      default_language: null,
      aesthetic_references: [],
      style_tags: [],
      global_avoid: [],
      performer_cast_member_id: null,
      suno_voice_id: 'voice-1',
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    }),
  );
  const { initialPlanSinger, ...sunoOptions } = options;
  await configureSuno(page, sunoOptions);
  await createTrack(page);
  await addPlan(page, initialPlanSinger);
}

export async function prepareArtistProfile(
  page: Page,
  options: {
    connected?: boolean;
    voices?: { own?: FixtureVoice[]; loved?: FixtureVoice[] };
    onPatch?: (body: Record<string, unknown>) => void;
  } = {},
) {
  await stubStudio(page, true, true);
  let artist = {
    id: 'artist-1',
    name: 'Fixture artist',
    persona: null as string | null,
    voice_notes: null,
    default_language: 'en',
    aesthetic_references: [] as string[],
    style_tags: [] as string[],
    global_avoid: [] as string[],
    performer_cast_member_id: null,
    suno_voice_id: 'voice-1' as string | null,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
  };
  await page.route('**/v1/studio/artists/artist-1', async (route) => {
    if (route.request().method() === 'PATCH') {
      const patch = route.request().postDataJSON() as { suno_voice_id?: string | null };
      options.onPatch?.(patch as Record<string, unknown>);
      if ('suno_voice_id' in patch)
        artist = { ...artist, suno_voice_id: patch.suno_voice_id ?? null };
      artist = { ...artist, updated_at: new Date().toISOString() };
    }
    return jsonRoute(artist)(route);
  });
  await configureSuno(page, options.voices ? { voices: options.voices } : {});
  if (options.connected === false) {
    await page.route(
      '**/v1/integrations/suno',
      jsonRoute({
        connected: false,
        status: null,
        scopes: null,
        connected_at: null,
        can_generate: false,
      }),
    );
  }
  await page.goto('/app/artists/artist-1/profile');
}

export async function openGenerateTab(page: Page) {
  await page.getByRole('button', { name: 'Add audio' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Add audio to this track' });
  await page.getByRole('tab', { name: 'Generate with Suno' }).click();
  return sheet;
}
