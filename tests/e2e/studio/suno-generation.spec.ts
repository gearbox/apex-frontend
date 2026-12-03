import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '../fixtures/auth.fixture';
import { jsonRoute } from '../helpers/api';
import { stubStudio } from './studio-fixture';

const account = (allowed: boolean) => ({
  plan_name: 'Premier',
  credits_remaining: 12,
  download_credits_remaining: 4,
  monthly_limit: 250,
  allowed_models: ['V5'],
  can: { generate_custom: allowed, advanced_controls: true, voices: true, download: true },
});

async function createTrack(page: import('@playwright/test').Page) {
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

async function addPlan(page: import('@playwright/test').Page) {
  await page.getByRole('link', { name: 'Paste from Suno' }).first().click();
  await page.getByLabel('Style of Music').fill('dream pop');
  await page.getByLabel('Lyrics').fill('[Verse]\nA line of lyrics');
  await page.getByRole('button', { name: 'Preview' }).click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText('New plan v1 and lyrics v1')).toBeVisible();
}

type FixtureSong = {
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
type FixtureGeneration = {
  id: string;
  track_id: string;
  status: 'queued' | 'submitted' | 'succeeded' | 'failed';
  error_code: string | null;
  detail: null;
  plan_version_id: string | null;
  lyrics_version_id: string | null;
  model: string | null;
  vocal_gender: string | null;
  voice_id: string | null;
  voice_source: 'none' | 'artist' | 'request';
  created_at: string;
  submitted_at: string | null;
  finished_at: string | null;
  songs: FixtureSong[];
};

function fixtureSong(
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

function fixtureGeneration(overrides: Partial<FixtureGeneration> = {}): FixtureGeneration {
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

function fixtureAudio(id = 'suno-audio') {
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
function keepAwareFixture(initial: FixtureGeneration[], options: { requireCredit?: boolean } = {}) {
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

async function configureSuno(
  page: import('@playwright/test').Page,
  options: {
    canGenerate?: boolean;
    accountMissing?: boolean;
    generations?: () => FixtureGeneration[];
    audios?: () => ReturnType<typeof fixtureAudio>[];
    submit?: (body: Record<string, unknown>) => { data: unknown; status?: number };
    keep?: (songId: string, body: Record<string, unknown>) => { data: unknown; status?: number };
    dismiss?: (songId: string) => void;
    songs?: () => Array<Record<string, unknown>>;
    importSong?: (body: Record<string, unknown>) => { data: unknown; status?: number };
  } = {},
) {
  const canGenerate = options.canGenerate ?? true;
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
      : jsonRoute(account(canGenerate))(route),
  );
  await page.route('**/v1/integrations/suno/songs**', (route) =>
    jsonRoute({ items: options.songs?.() ?? [], next_cursor: null })(route),
  );
  await page.route('**/v1/studio/tracks/t1/audio**', (route) =>
    jsonRoute({ items: options.audios?.() ?? [], limit: 30, has_more: false, next_cursor: null })(
      route,
    ),
  );
  await page.route('**/v1/studio/tracks/t1/suno-generations**', async (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      const result = options.submit?.(body) ?? {
        data: fixtureGeneration({ status: 'queued', songs: [] }),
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

async function prepareTrack(
  page: import('@playwright/test').Page,
  options: Parameters<typeof configureSuno>[1] = {},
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
  await configureSuno(page, options);
  await createTrack(page);
  await addPlan(page);
}

async function openGenerateTab(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: 'Add audio' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Add audio to this track' });
  await page.getByRole('tab', { name: 'Generate with Suno' }).click();
  return sheet;
}

test('@cross-browser submits the snapshotted current pair with an idempotency key', async ({
  authenticatedPage: page,
}) => {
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
  const generateAllowed = true;
  let generation: Record<string, unknown> | null = null;
  let submittedBody: Record<string, unknown> | null = null;
  let idempotencyKey: string | undefined;

  await page.route('**/v1/integrations/suno', (route) =>
    jsonRoute({
      connected: true,
      status: 'active',
      scopes: 'library:read download',
      connected_at: '2026-11-01T00:00:00Z',
      can_generate: generateAllowed,
    })(route),
  );
  await page.route('**/v1/integrations/suno/account', (route) =>
    jsonRoute(account(generateAllowed))(route),
  );
  await page.route('**/v1/studio/tracks/t1/suno-generations**', (route) =>
    jsonRoute({
      items: generation ? [generation] : [],
      limit: 20,
      has_more: false,
      next_cursor: null,
    })(route),
  );
  await page.route('**/v1/studio/tracks/t1/suno-generations', async (route) => {
    submittedBody = route.request().postDataJSON() as Record<string, unknown>;
    idempotencyKey = route.request().headers()['idempotency-key'];
    generation = {
      id: 'suno-generation-1',
      track_id: 't1',
      status: 'queued',
      error_code: null,
      detail: null,
      plan_version_id: submittedBody.plan_version_id,
      lyrics_version_id: submittedBody.lyrics_version_id,
      model: submittedBody.model ?? null,
      vocal_gender: submittedBody.vocal_gender ?? null,
      voice_id: 'voice-1',
      voice_source: 'artist',
      created_at: '2026-12-01T10:00:00Z',
      submitted_at: null,
      finished_at: null,
      songs: [],
    };
    return jsonRoute(generation, 202)(route);
  });

  await createTrack(page);
  await addPlan(page);
  await page.getByRole('button', { name: 'Add audio' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Add audio to this track' });
  await expect(sheet).toBeVisible();
  await page.getByRole('tab', { name: 'Generate with Suno' }).click();
  await expect(page.getByRole('tab', { name: 'Generate with Suno' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(sheet.getByText('Song credits left: 12')).toBeVisible();
  await expect(sheet.getByLabel('Artist’s voice')).toBeVisible();
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze()
    ).violations,
  ).toEqual([]);

  await sheet.getByRole('button', { name: 'Generate 2 songs' }).click();
  await expect(page.getByRole('heading', { name: 'Suno songs' })).toBeVisible();
  await expect(page.getByText('Waiting to start')).toBeVisible();
  expect(idempotencyKey).toMatch(/^[0-9a-f-]{36}$/i);
  expect(submittedBody).toMatchObject({
    plan_version_id: expect.any(String),
    lyrics_version_id: expect.any(String),
  });
  expect(submittedBody).not.toHaveProperty('voice_id');
  expect(submittedBody).not.toHaveProperty('vocal_gender');
});

test('@cross-browser Allow generating reopens the Generate tab after the OAuth return', async ({
  authenticatedPage: page,
}) => {
  await stubStudio(page, true, true);
  let canGenerate = false;
  let authorizeBody: Record<string, unknown> | null = null;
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
    jsonRoute(account(canGenerate))(route),
  );
  await page.route('**/v1/integrations/suno/authorize', async (route) => {
    authorizeBody = route.request().postDataJSON() as Record<string, unknown>;
    canGenerate = true;
    const body = authorizeBody as { return_to: string };
    return jsonRoute({
      authorization_url: `${new URL(page.url()).origin}${body.return_to}#suno=connected`,
    })(route);
  });
  await page.route('**/v1/studio/tracks/t1/suno-generations**', (route) =>
    jsonRoute({ items: [], limit: 20, has_more: false, next_cursor: null })(route),
  );

  await createTrack(page);
  await addPlan(page);
  await page.getByRole('button', { name: 'Add audio' }).first().click();
  await page.getByRole('tab', { name: 'Generate with Suno' }).click();
  await page.getByRole('button', { name: 'Allow generating' }).click();

  const sheet = page.getByRole('dialog', { name: 'Add audio to this track' });
  await expect(sheet).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Generate with Suno' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(sheet.getByText('Song credits left: 12')).toBeVisible();
  expect(authorizeBody).toEqual({
    return_to: '/app/studio/p1/tracks/t1?suno=generate',
    generate: true,
  });
});

test('@cross-browser polls generation progress and keeps streaming playback seek disabled', async ({
  authenticatedPage: page,
}) => {
  await page.clock.install();
  let listRead = 0;
  let created: FixtureGeneration | null = null;
  const queued = fixtureGeneration({ status: 'queued', songs: [] });
  const submitted = fixtureGeneration({
    status: 'submitted',
    songs: [fixtureSong('stream-song', 'Streaming result', 'pending')],
  });
  const streaming = fixtureGeneration({
    status: 'submitted',
    songs: [
      { ...fixtureSong('stream-song', 'Streaming result', 'streaming', true), duration_ms: null },
    ],
  });
  const succeeded = fixtureGeneration({
    songs: [fixtureSong('stream-song', 'Streaming result', 'complete', true)],
  });
  await prepareTrack(page, {
    submit: () => {
      created = queued;
      listRead = 0;
      return { data: queued, status: 202 };
    },
    generations: () => {
      if (!created) return [];
      const progression = [queued, submitted, streaming, succeeded];
      const current = progression[Math.min(listRead, progression.length - 1)]!;
      listRead++;
      created = current;
      return [current];
    },
  });
  const sheet = await openGenerateTab(page);
  await sheet.getByRole('button', { name: 'Generate 2 songs' }).click();
  await expect(page.getByText('Waiting to start')).toBeVisible();

  await page.clock.fastForward(15_000);
  await expect(page.getByText('Suno is making 2 songs…').first()).toBeVisible();
  await page.clock.fastForward(15_000);
  const card = page.locator('#suno-generation-generation-1');
  await expect(card.getByText('Streaming result')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Play audio' })).toBeEnabled();
  await expect(card.getByRole('slider')).toHaveAttribute('aria-disabled', 'true');

  await page.clock.fastForward(15_000);
  await expect(card.getByText('Songs ready')).toBeVisible();
});

test('@cross-browser keeps a song after credit confirmation and highlights its audio row', async ({
  authenticatedPage: page,
}) => {
  const f = keepAwareFixture([], { requireCredit: true });
  const generated = fixtureGeneration({ id: 'generation-1' });
  let keepCalls = 0;
  await prepareTrack(page, {
    generations: f.generations,
    audios: f.audios,
    submit: () => {
      f.setGenerations([generated]);
      return { data: generated, status: 202 };
    },
    keep: (songId, body) => {
      keepCalls++;
      return f.keep(songId, body);
    },
  });
  const sheet = await openGenerateTab(page);
  await sheet.getByRole('button', { name: 'Generate 2 songs' }).click();
  const card = page.locator('#suno-generation-generation-1');
  await expect(card.getByText('Generated song one')).toBeVisible();
  const songRow = card.locator('li').filter({ hasText: 'Generated song one' });
  await songRow.locator('[data-song-keep-button]').click();
  await songRow.locator('[data-keep-confirm]').click();
  const creditDialog = page.getByRole('dialog', { name: 'Use a Suno download credit?' });
  await expect(creditDialog.getByText('Download credits left: 4')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(creditDialog).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Suno songs' })).toBeVisible();
  await expect(card.getByText('Generated song one')).toBeVisible();

  await songRow.locator('[data-song-keep-button]').click();
  await songRow.locator('[data-keep-confirm]').click();
  const refetched = page.waitForResponse(
    (response) =>
      response.url().includes('/v1/studio/tracks/t1/suno-generations') &&
      response.request().method() === 'GET',
  );
  await creditDialog.getByRole('button', { name: 'Use a credit' }).click();
  await refetched;
  await expect(songRow.getByRole('button', { name: 'Kept · audio v1' })).toBeVisible();
  await expect(page.locator('#track-audio-row-suno-audio')).toHaveClass(/bg-accent\/10/);
  expect(keepCalls).toBe(3);
  expect(f.keepBodies[0]?.body).not.toHaveProperty('confirm_download_credit');
  expect(f.keepBodies[1]?.body).not.toHaveProperty('confirm_download_credit');
  expect(f.keepBodies[2]?.body).toMatchObject({ confirm_download_credit: true, timing: true });
});

test('@cross-browser dismiss removes a song and confirms it stays in the Suno library', async ({
  authenticatedPage: page,
}) => {
  let current = fixtureGeneration();
  await prepareTrack(page, {
    generations: () => [current],
    dismiss: (songId) => {
      current = { ...current, songs: current.songs.filter((song) => song.id !== songId) };
    },
  });
  const card = page.locator('#suno-generation-generation-1');
  const songRow = card.locator('li').filter({ hasText: 'Generated song two' });
  await songRow.getByRole('button', { name: 'Dismiss' }).click();
  const dialog = page.getByRole('dialog', { name: 'Remove Suno song?' });
  await expect(dialog.getByText(/It stays in your Suno library/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Dismiss' }).click();
  await expect(card.getByText('Generated song two')).toHaveCount(0);
  await expect(card.getByText('Generated song one')).toBeVisible();
});

test('@cross-browser failed generations show the timeout text and Try keeping action', async ({
  authenticatedPage: page,
}) => {
  const failed = fixtureGeneration({
    status: 'failed',
    error_code: 'suno_generation_timeout',
    songs: [
      fixtureSong('errored-song', 'Errored Suno result', 'error'),
      fixtureSong('late-song', 'Late Suno result', 'streaming'),
    ],
  });
  const f = keepAwareFixture([failed]);
  await prepareTrack(page, { generations: f.generations, audios: f.audios, keep: f.keep });
  await expect(
    page.getByText('Suno took too long. A song may still finish: try keeping it.'),
  ).toBeVisible();
  const tryKeeping = page.getByRole('button', { name: 'Try keeping it' });
  await expect(tryKeeping).toBeVisible();
  await tryKeeping.click();
  const card = page.locator('#suno-generation-generation-1');
  const lateSong = card.locator('li').filter({ hasText: 'Late Suno result' });
  const keepButton = lateSong.locator('[data-song-keep-button]');
  await expect(keepButton).toBeFocused();
  await expect(keepButton).toBeEnabled();
  const refetched = page.waitForResponse(
    (response) =>
      response.url().includes('/v1/studio/tracks/t1/suno-generations') &&
      response.request().method() === 'GET',
  );
  await lateSong.locator('[data-keep-confirm]').click();
  await refetched;
  await expect(lateSong.getByRole('button', { name: 'Kept · audio v1' })).toBeVisible();
  expect(f.keepBodies.map((keep) => keep.songId)).toEqual(['late-song']);
});

test('@cross-browser track deletion is blocked while Suno is generating', async ({
  authenticatedPage: page,
}) => {
  const active = fixtureGeneration({ status: 'submitted', songs: [] });
  await prepareTrack(page, { generations: () => [active] });
  await expect(page.getByText('Suno is making 2 songs…').first()).toBeVisible();
  const backToProject = page.getByRole('link', { name: 'Back to project' });
  if (await backToProject.isVisible()) await backToProject.click();
  await page.getByRole('button', { name: 'Actions for Track one' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete' });
  await expect(
    dialog.getByText(
      'Suno is still making songs for this track. You can delete it once they arrive.',
    ),
  ).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Delete' })).toBeDisabled();
});

test('@cross-browser account 404 hides generation UI while Suno imports still work', async ({
  authenticatedPage: page,
}) => {
  await prepareTrack(page, {
    canGenerate: false,
    accountMissing: true,
    songs: () => [
      {
        id: 'import-song',
        title: 'Existing Suno song',
        duration_ms: 30_000,
        created_at: '2026-11-01T00:00:00Z',
        has_lyrics: true,
        image_url: null,
      },
    ],
  });
  await expect(page.getByRole('tab', { name: 'Generate with Suno' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Suno songs' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Add audio' }).first().click();
  await page.getByRole('tab', { name: 'From Suno' }).click();
  await page.getByRole('button', { name: 'Existing Suno song' }).click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Add audio to this track' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Suno songs' })).toHaveCount(0);
  await expect(page.getByText('Audio v1').last()).toBeVisible();
});

test('@cross-browser axe covers the Generate tab, Suno panel, and keep credit dialog', async ({
  authenticatedPage: page,
}) => {
  const generation = fixtureGeneration();
  await prepareTrack(page, {
    generations: () => [generation],
    keep: () => ({
      status: 409,
      data: {
        error: 'suno_download_requires_credit',
        message: 'Credit required',
        status_code: 409,
        detail: { confirm_field: 'confirm_download_credit', download_credits_remaining: 4 },
      },
    }),
  });
  const sheet = await openGenerateTab(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('heading', { name: 'Suno songs' })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  const card = page.locator('#suno-generation-generation-1');
  const songRow = card.locator('li').filter({ hasText: 'Generated song one' });
  await songRow.getByRole('button', { name: 'Keep' }).click();
  await songRow.locator('[data-keep-confirm]').click();
  await expect(page.getByRole('dialog', { name: 'Use a Suno download credit?' })).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
