import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/auth.fixture';
import { jsonRoute } from '../helpers/api';
import { stubStudio } from './studio-fixture';

const now = new Date().toISOString();
const currentPlan = {
  id: 'plan-t1-v1',
  track_id: 't1',
  version_number: 1,
  parent_version_id: null,
  origin: 'user',
  schema_version: 2,
  content_hash: 'plan-hash-t1-v1',
  created_at: now,
  is_current: true,
  kind: 'plan',
  content: {
    title: 'Track one',
    instrumental: false,
    global_style: { tags: [], avoid: [] },
    references: [],
    sections: [],
  },
};

function audioMedia(id: string) {
  return {
    media_type: 'audio',
    original: {
      url: `/v1/content/uploads/${id}`,
      width: null,
      height: null,
      content_type: 'audio/wav',
      size_bytes: 480_044,
      duration_ms: 30_000,
    },
    variants: [],
    asset_ref: `upload:${id}`,
  };
}

function wavFixture(): Buffer {
  const sampleRate = 8000;
  const seconds = 30;
  const dataSize = sampleRate * seconds * 2;
  const wav = Buffer.alloc(44 + dataSize);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + dataSize, 4);
  wav.write('WAVE', 8);
  wav.write('fmt ', 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(dataSize, 40);
  return wav;
}

function trackDetail(audios: Array<Record<string, unknown>>) {
  const currentAudio = audios.find((audio) => audio.is_current) ?? null;
  return {
    id: 't1',
    library_project_id: 'p1',
    position: 0,
    title: 'Track one',
    current_plan_version_id: currentPlan.id,
    current_lyrics_version_id: null,
    current_audio_version_id: currentAudio?.id ?? null,
    created_at: now,
    updated_at: now,
    current_plan: currentPlan,
    current_lyrics: null,
    current_audio: currentAudio,
  };
}

async function createTrackFromNewProject(page: Page) {
  await page.getByLabel('Project name').fill('Audio release');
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

async function createTrack(page: Page) {
  await page.goto('/app/studio/new');
  await createTrackFromNewProject(page);
}

async function openTrackFromStudioHome(page: Page) {
  await page.locator('a[href="/app/studio/p1"]').filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/app\/studio\/p1$/);
  await page
    .locator('a[href="/app/studio/p1/tracks/t1"]')
    .filter({ visible: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/app\/studio\/p1\/tracks\/t1$/);
}

async function goBackToAudioLibrary(page: Page) {
  for (let step = 0; step < 5 && !/\/app\/library\?media=audio(?:&|$)/.test(page.url()); step++) {
    await page.goBack();
  }
  await expect(page).toHaveURL(/\/app\/library\?media=audio(?:&|$)/);
}

async function addAudioVersion(page: Page, filename: string, retry = false) {
  await page.getByRole('button', { name: 'Add audio' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add audio to this track' });
  await dialog.locator('input[type="file"]').setInputFiles({
    name: filename,
    mimeType: 'audio/wav',
    buffer: Buffer.from('mock audio bytes'),
  });
  await dialog.getByRole('button', { name: 'Add audio' }).click();
  if (retry) await dialog.getByRole('button', { name: 'Try again' }).click();
  await expect(dialog).toHaveCount(0);
}

async function installAudioApi(page: Page, options: { labelIssueOnFirstAttach?: boolean } = {}) {
  const audios: Array<Record<string, unknown>> = [];
  const uploads = new Map<string, ReturnType<typeof audioMedia>>();
  const libraryItems = new Map<string, Record<string, unknown>>();
  const holdCounts = new Map<string, number>();
  let uploadCount = 0;
  let attachCount = 0;
  let libraryReadCount = 0;
  const attachBodies: Record<string, unknown>[] = [];
  let failNextAttach = true;
  let nextVersion = 1;

  await page.route('**/v1/studio/tracks/t1', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(trackDetail(audios)),
    }),
  );
  await page.route('**/v1/studio/tracks/t1/audio**', async (route) => {
    const request = route.request();
    if (request.method() === 'GET') {
      const url = new URL(request.url());
      const offset = Number(url.searchParams.get('cursor') ?? 0);
      const items = [...audios].sort(
        (left, right) => Number(right.version_number) - Number(left.version_number),
      );
      return jsonRoute({
        items: items.slice(offset),
        limit: 30,
        has_more: false,
        next_cursor: null,
      })(route);
    }
    if (request.method() === 'POST') {
      attachCount++;
      const body = request.postDataJSON() as Record<string, unknown>;
      attachBodies.push(body);
      if (failNextAttach) {
        failNextAttach = false;
        if (options.labelIssueOnFirstAttach) {
          return jsonRoute(
            {
              error: 'document_invalid',
              message: 'Invalid audio label.',
              status_code: 422,
              detail: { issues: [{ path: 'label', code: 'too_long_after_normalization' }] },
            },
            422,
          )(route);
        }
        return jsonRoute(
          { error: 'server_error', message: 'temporary failure', status_code: 500 },
          500,
        )(route);
      }
      const assetRef = String(body.asset);
      const uploadId = assetRef.replace(/^upload:/, '');
      const asset = uploads.get(uploadId) ?? audioMedia(uploadId);
      const nextHoldCount = (holdCounts.get(assetRef) ?? 0) + 1;
      holdCounts.set(assetRef, nextHoldCount);
      const libraryItem = libraryItems.get(assetRef);
      if (libraryItem) {
        libraryItem.held = true;
        libraryItem.expires_at = null;
      }
      const item = {
        id: `audio-t1-${nextVersion}`,
        track_id: 't1',
        version_number: nextVersion++,
        label: body.label ?? null,
        origin: 'upload',
        external: null,
        asset,
        duration_ms: 30_000,
        plan_version_id: body.plan_version_id ?? null,
        lyrics_version_id: body.lyrics_version_id ?? null,
        is_current: false,
        current_timeline_id: null,
        timeline_count: 0,
        timeline_complete: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      audios.push(item);
      return jsonRoute(item, 201)(route);
    }
    return route.fallback();
  });
  await page.route('**/v1/studio/tracks/t1/current', async (route) => {
    const body = route.request().postDataJSON() as { audio_version_id?: string | null };
    const audioId = body.audio_version_id ?? null;
    for (const audio of audios) audio.is_current = audio.id === audioId;
    return jsonRoute({
      id: 't1',
      library_project_id: 'p1',
      position: 0,
      title: 'Track one',
      current_plan_version_id: currentPlan.id,
      current_lyrics_version_id: null,
      current_audio_version_id: audioId,
      created_at: now,
      updated_at: new Date().toISOString(),
    })(route);
  });
  await page.route('**/v1/studio/audio/*', async (route) => {
    const audioId = new URL(route.request().url()).pathname.split('/').at(-1);
    const index = audios.findIndex((audio) => audio.id === audioId);
    if (index < 0)
      return jsonRoute(
        { error: 'audio_version_not_found', message: 'missing', status_code: 404 },
        404,
      )(route);
    if (route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      audios[index] = { ...audios[index], ...body, updated_at: new Date().toISOString() };
      return jsonRoute(audios[index])(route);
    }
    const assetRef = (audios[index].asset as ReturnType<typeof audioMedia>).asset_ref;
    const nextHoldCount = Math.max(0, (holdCounts.get(assetRef) ?? 1) - 1);
    holdCounts.set(assetRef, nextHoldCount);
    const libraryItem = libraryItems.get(assetRef);
    if (libraryItem) {
      libraryItem.held = nextHoldCount > 0;
      libraryItem.expires_at =
        nextHoldCount > 0 ? null : new Date(Date.now() + 30 * 86400000).toISOString();
    }
    audios.splice(index, 1);
    return route.fulfill({ status: 204 });
  });
  await page.route(
    (url) => url.pathname === '/v1/library',
    (route) => {
      libraryReadCount++;
      const mediaType = new URL(route.request().url()).searchParams.get('media_type');
      const items = [...libraryItems.values()].filter(
        (item) =>
          !mediaType || (item.media as ReturnType<typeof audioMedia>).media_type === mediaType,
      );
      return jsonRoute({
        items,
        limit: 20,
        has_more: false,
        next_cursor: null,
      })(route);
    },
  );
  await page.route('**/v1/storage/upload', async (route) => {
    uploadCount++;
    const body = route.request().postDataBuffer()?.toString('latin1') ?? '';
    const filename = /filename="([^"]+)"/u.exec(body)?.[1] ?? 'recording.mp3';
    if (filename === 'too-short.mp3')
      return jsonRoute(
        {
          error: 'audio_duration_out_of_range',
          message: 'Audio duration is outside the supported range.',
          status_code: 422,
          detail: { min_seconds: 5, max_seconds: 900 },
        },
        422,
      )(route);
    const id = `audio-upload-${uploadCount}`;
    const media = audioMedia(id);
    uploads.set(id, media);
    libraryItems.set(media.asset_ref, {
      asset_ref: media.asset_ref,
      source: 'upload',
      media,
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 86400000).toISOString(),
      display_title: null,
      original_filename: filename,
      display_filename: filename,
      is_favorite: false,
      duration_ms: 30_000,
      job_id: null,
      output_count: null,
      model: null,
      generation_type: null,
      held: false,
      available_actions: ['favorite', 'rename', 'download', 'delete'],
      tags: [],
    });
    return jsonRoute(
      {
        id,
        filename,
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 30 * 86400000).toISOString(),
        media,
      },
      201,
    )(route);
  });
  await page.route('**/v1/library/assets/*/peaks**', (route) =>
    jsonRoute({
      version: 1,
      buckets: 1024,
      level: 'overview',
      peaks: Array.from({ length: 2048 }, (_, index) => (index % 2 ? 64 : -64)),
    })(route),
  );
  await page.route('**/v1/library/assets/**', (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith('/peaks')) {
      return jsonRoute({
        version: 1,
        buckets: 1024,
        level: 'overview',
        peaks: Array.from({ length: 2048 }, (_, index) => (index % 2 ? 64 : -64)),
      })(route);
    }
    const encodedAssetRef = pathname.split('/assets/').at(-1) ?? '';
    const assetRef = decodeURIComponent(encodedAssetRef);
    const item = libraryItems.get(assetRef);
    if (!item)
      return jsonRoute({ error: 'not_found', message: 'missing', status_code: 404 }, 404)(route);
    return jsonRoute({
      ...item,
      prompt: null,
      negative_prompt: null,
      provider: null,
      aspect_ratio: null,
      token_cost: null,
      completed_at: null,
      lineage: null,
      descendants: { job_count: 0, frame_count: 0 },
    })(route);
  });
  await page.route('**/v1/content/uploads/*', async (route) =>
    route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'audio/wav', 'Accept-Ranges': 'bytes' },
      body: wavFixture(),
    }),
  );

  return {
    get uploadCount() {
      return uploadCount;
    },
    get attachCount() {
      return attachCount;
    },
    get libraryReadCount() {
      return libraryReadCount;
    },
    attachBodies,
  };
}

test(
  'adds, retries, plays, seeks, renames and switches track audio versions',
  { tag: '@cross-browser' },
  async ({ authenticatedPage: page }, testInfo) => {
    test.skip(
      testInfo.project.name === 'mobile-safari',
      'Audio codec playback is covered on Chrome; iOS PWA playback is a staging check.',
    );
    await stubStudio(page, true, true);
    const requests = await installAudioApi(page);
    await createTrack(page);

    await page.getByRole('heading', { name: 'Audio', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Add audio' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Add audio to this track' });
    await expect(
      dialog.getByRole('checkbox', { name: 'This recording sings the current song (plan v1)' }),
    ).toBeChecked();
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(
      axe.violations.filter((violation) =>
        ['serious', 'critical'].includes(violation.impact ?? ''),
      ),
    ).toEqual([]);

    await dialog.locator('input[type="file"]').setInputFiles({
      name: 'first.wav',
      mimeType: 'audio/wav',
      buffer: Buffer.from('mock audio bytes'),
    });
    await dialog.getByRole('button', { name: 'Add audio' }).click();
    await expect(dialog.getByRole('button', { name: 'Try again' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText('Audio versions: 1 / 20')).toBeVisible();
    expect(requests.uploadCount).toBe(1);
    expect(requests.attachCount).toBe(2);
    expect(requests.attachBodies[0]).toEqual(requests.attachBodies[1]);
    expect(requests.attachBodies[0]).toMatchObject({
      plan_version_id: currentPlan.id,
      lyrics_version_id: null,
    });

    const currentAudioCard = page.locator('article').first();
    const play = currentAudioCard.getByRole('button', { name: 'Play audio' });
    await play.click();
    const slider = currentAudioCard.getByRole('slider', { name: 'Seek through audio' });
    await expect
      .poll(async () => Number(await slider.getAttribute('aria-valuemax')))
      .toBeGreaterThan(0);
    await slider.focus();
    await page.keyboard.press('ArrowRight');
    await expect
      .poll(async () => Number(await slider.getAttribute('aria-valuenow')))
      .toBeGreaterThan(0);
    await currentAudioCard.getByRole('button', { name: 'Pause audio' }).click();

    await page.getByRole('button', { name: 'Add audio' }).first().click();
    const secondDialog = page.getByRole('dialog', { name: 'Add audio to this track' });
    await secondDialog.getByRole('checkbox', { name: 'Make this the current audio' }).uncheck();
    await secondDialog.locator('input[type="file"]').setInputFiles({
      name: 'second.wav',
      mimeType: 'audio/wav',
      buffer: Buffer.from('mock audio bytes'),
    });
    await secondDialog.getByRole('button', { name: 'Add audio' }).click();
    await expect(page.getByText('Audio versions: 2 / 20')).toBeVisible();
    await expect(page.getByRole('button', { name: 'All versions (2)' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    const newest = page.locator('#track-audio-row-audio-t1-2');
    await newest.locator('[data-audio-menu]').click();
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    const renameDialog = page.getByRole('dialog', { name: 'Rename' });
    await renameDialog.getByLabel('Label (optional)').fill('Final take');
    await renameDialog.getByRole('button', { name: 'Save' }).click();
    await newest.locator('[data-audio-menu]').click();
    await page.getByRole('menuitem', { name: 'Make current' }).click();
    await expect(page.locator('article').getByText('Final take')).toBeVisible();

    const oldest = page.locator('#track-audio-row-audio-t1-1');
    await oldest.locator('[data-audio-menu]').click();
    await page.getByRole('menuitem', { name: 'Delete audio version' }).click();
    const deleteDialog = page.getByRole('dialog', { name: 'Delete audio version' });
    await deleteDialog.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('Audio versions: 1 / 20')).toBeVisible();

    await page.getByRole('button', { name: 'Add audio' }).first().click();
    const invalidDialog = page.getByRole('dialog', { name: 'Add audio to this track' });
    await invalidDialog.locator('input[type="file"]').setInputFiles({
      name: 'too-short.mp3',
      mimeType: 'audio/mpeg',
      buffer: Buffer.from('mock audio bytes'),
    });
    await invalidDialog.getByRole('button', { name: 'Add audio' }).click();
    await expect(invalidDialog.getByRole('alert')).toContainText('5');
    expect(requests.attachCount).toBe(3);
  },
);

test(
  'reopened add-audio retry keeps the rejected label until it is corrected',
  { tag: '@cross-browser' },
  async ({ authenticatedPage: page }) => {
    await stubStudio(page, true, true);
    const requests = await installAudioApi(page, { labelIssueOnFirstAttach: true });
    await createTrack(page);

    await page.getByRole('button', { name: 'Add audio' }).first().click();
    let dialog = page.getByRole('dialog', { name: 'Add audio to this track' });
    await dialog.getByLabel('Label (optional)').fill('Rejected take');
    await dialog.locator('input[type="file"]').setInputFiles({
      name: 'rejected.wav',
      mimeType: 'audio/wav',
      buffer: Buffer.from('mock audio bytes'),
    });
    await dialog.getByRole('button', { name: 'Add audio' }).click();
    await expect(dialog.getByRole('alert')).toContainText('This value is longer than allowed.');
    const firstRetry = dialog.getByRole('button', { name: 'Try again' });
    await expect(firstRetry).toBeDisabled();
    await expect(dialog.getByText('Change the label to try again.')).toBeVisible();

    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
    await page.getByRole('button', { name: 'Add audio' }).first().click();
    dialog = page.getByRole('dialog', { name: 'Add audio to this track' });

    const label = dialog.getByLabel('Label (optional)');
    await expect(label).toHaveValue('Rejected take');
    await expect(dialog.locator('input[type="file"]')).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Try again' })).toBeDisabled();
    await label.fill('Corrected take');
    await expect(dialog.getByRole('button', { name: 'Try again' })).toBeEnabled();
    await dialog.getByRole('button', { name: 'Try again' }).click();

    await expect(page.getByText('Audio versions: 1 / 20')).toBeVisible();
    expect(requests.attachBodies).toHaveLength(2);
    expect(requests.attachBodies[1]).toMatchObject({ label: 'Corrected take' });
    await expect(page.locator('#track-audio-row-audio-t1-1')).toContainText('Corrected take');
  },
);

test(
  'keeps a single version menu reachable at the bottom of the viewport',
  { tag: '@cross-browser' },
  async ({ authenticatedPage: page }) => {
    await stubStudio(page, true, true);
    await installAudioApi(page);
    await createTrack(page);

    await page.getByRole('button', { name: 'Add audio' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Add audio to this track' });
    await dialog.getByRole('checkbox', { name: 'Make this the current audio' }).uncheck();
    await dialog.locator('input[type="file"]').setInputFiles({
      name: 'single-version.wav',
      mimeType: 'audio/wav',
      buffer: Buffer.from('mock audio bytes'),
    });
    await dialog.getByRole('button', { name: 'Add audio' }).click();
    await dialog.getByRole('button', { name: 'Try again' }).click();

    await expect(page.getByText('Audio versions: 1 / 20')).toBeVisible();
    await expect(page.getByRole('button', { name: 'All versions (1)' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    const row = page.locator('#track-audio-row-audio-t1-1');
    const trigger = row.locator('[data-audio-menu]');
    await trigger.evaluate((element) =>
      element.scrollIntoView({ block: 'end', inline: 'nearest' }),
    );
    await trigger.click();

    const deleteItem = page.getByRole('menuitem', { name: 'Delete audio version' });
    await expect(deleteItem).toBeInViewport();
    await deleteItem.click();
    await expect(page.getByRole('dialog', { name: 'Delete audio version' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
  },
);

test(
  'library hold metadata refreshes after deleting an attached audio version',
  { tag: '@cross-browser' },
  async ({ authenticatedPage: page }) => {
    await stubStudio(page, true, true);
    const requests = await installAudioApi(page);
    await page.goto('/app/library');
    await page.getByRole('button', { name: 'Audio', exact: true }).click();
    await expect(page).toHaveURL(/\/app\/library\?media=audio$/);
    await page.locator('a[href="/app/studio"]').filter({ visible: true }).first().click();
    await expect(page).toHaveURL(/\/app\/studio$/);
    await page.getByRole('link', { name: 'New project' }).first().click();
    await expect(page).toHaveURL(/\/app\/studio\/new$/);
    await createTrackFromNewProject(page);
    await addAudioVersion(page, 'first.wav', true);
    await addAudioVersion(page, 'second.wav');
    await expect(page.getByText('Audio versions: 2 / 20')).toBeVisible();

    await goBackToAudioLibrary(page);
    await expect(page.getByText(/2\s*loaded/i)).toBeVisible();
    const secondAsset = page.getByRole('button', { name: 'second.wav', exact: true });
    await secondAsset.click();
    const heldDetails = page.getByRole('dialog').last();
    await expect(heldDetails.getByTestId('library-held-badge')).toBeVisible();
    await expect(heldDetails.getByText('No expiry while in use')).toBeVisible();
    const libraryReadsBeforeDelete = requests.libraryReadCount;

    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Asset details' })).toHaveCount(0);
    await page.locator('a[href="/app/studio"]').filter({ visible: true }).first().click();
    await expect(page).toHaveURL(/\/app\/studio$/);
    await openTrackFromStudioHome(page);
    await page.getByRole('button', { name: 'All versions (2)' }).click();
    const secondVersion = page.locator('#track-audio-row-audio-t1-2');
    await secondVersion.locator('[data-audio-menu]').click();
    await page.getByRole('menuitem', { name: 'Delete audio version' }).click();
    const deleteDialog = page.getByRole('dialog', { name: 'Delete audio version' });
    await deleteDialog.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('Audio versions: 1 / 20')).toBeVisible();

    await goBackToAudioLibrary(page);
    await expect.poll(() => requests.libraryReadCount).toBeGreaterThan(libraryReadsBeforeDelete);
    await expect(page.getByText(/2\s*loaded/i)).toBeVisible();
    const refreshedAsset = page.getByRole('button', { name: 'second.wav', exact: true });
    const assetCard = refreshedAsset.locator('xpath=..');
    await expect(assetCard.getByTestId('library-held-badge')).toHaveCount(0);
    await refreshedAsset.click();
    const refreshedDetails = page.getByRole('dialog').last();
    await expect(refreshedDetails.getByText('No expiry while in use')).toHaveCount(0);
    await expect(refreshedDetails.getByText(/in \d+[dhwmy]/)).toBeVisible();
  },
);
