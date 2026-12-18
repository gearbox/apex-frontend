import { Buffer } from 'node:buffer';
import AxeBuilder from '@axe-core/playwright';
import type { Page, Route } from '@playwright/test';
import sharp from 'sharp';
import { test, expect } from '../fixtures/auth.fixture';
import { jsonRoute } from '../helpers/api';
import { fixtureAudio } from './suno-fixture';
import { createStudioTrack, stubStudio } from './studio-fixture';

const now = '2026-12-15T00:00:00.000Z';
const albumAssetId = '10000000-0000-4000-8000-000000000001';
const trackAssetId = '10000000-0000-4000-8000-000000000002';
const sunoCoverAssetId = '10000000-0000-4000-8000-000000000003';
const albumAssetRef = `upload:${albumAssetId}`;
const trackAssetRef = `upload:${trackAssetId}`;
const sunoCoverAssetRef = 'upload:suno-cover-wide';
const jpeg = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABAf/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPxB//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPxB//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxB//9k=',
  'base64',
);

function artwork(assetId: string, assetRef: string, source: 'track' | 'project') {
  return {
    source,
    distribution_ready: false,
    asset: {
      media_type: 'image',
      asset_ref: assetRef,
      original: {
        url: `/v1/content/uploads/${assetId}`,
        width: 1000,
        height: 1000,
        content_type: 'image/jpeg',
        size_bytes: jpeg.byteLength,
      },
      variants: [],
    },
  };
}

function libraryItem() {
  return {
    asset_ref: albumAssetRef,
    source: 'upload',
    media: artwork(albumAssetId, albumAssetRef, 'project').asset,
    created_at: now,
    expires_at: null,
    display_title: null,
    original_filename: 'album-cover.jpg',
    display_filename: 'album-cover.jpg',
    is_favorite: false,
    duration_ms: null,
    job_id: null,
    output_count: null,
    model: null,
    generation_type: null,
    available_actions: ['download', 'favorite', 'delete'],
  };
}

async function installReleaseKitApi(
  page: Page,
  options: { sunoCover?: 'success' | 'refusal' } = {},
) {
  const profile = {
    library_project_id: 'p1',
    name: 'Track releases',
    description: null as string | null,
    artwork: null as ReturnType<typeof artwork> | null,
    release_kind: 'single' as string,
    artist_id: null as string | null,
    concept: null as string | null,
    track_count: 1,
    created_at: now,
    updated_at: now,
  };
  const track = {
    id: 't1',
    library_project_id: 'p1',
    position: 0,
    title: 'Release track',
    caption: null as string | null,
    story: null as string | null,
    artwork: null as ReturnType<typeof artwork> | null,
    current_plan_version_id: null,
    current_lyrics_version_id: null,
    current_audio_version_id: null,
    created_at: now,
    updated_at: now,
  };
  let uploads = 0;
  let coverImports = 0;
  let coverRequestBody: unknown;
  const contentJpeg =
    options.sunoCover === 'refusal'
      ? await sharp({
          create: { width: 1200, height: 800, channels: 3, background: '#d9485f' },
        })
          .jpeg()
          .toBuffer()
      : jpeg;

  const resolvedTrack = () => ({
    ...track,
    artwork: track.artwork ?? (profile.artwork ? { ...profile.artwork, source: 'project' } : null),
  });
  const detail = () => ({
    ...resolvedTrack(),
    current_plan: null,
    current_lyrics: null,
    current_audio: null,
  });

  await page.route(
    (url) => url.pathname === '/v1/studio/projects/p1',
    (route: Route) => {
      if (route.request().method() === 'GET') return jsonRoute(profile)(route);
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        profile.release_kind = String(body.release_kind);
        profile.artist_id = (body.artist_id as string | null) ?? null;
        profile.concept = (body.concept as string | null) ?? null;
        profile.updated_at = new Date().toISOString();
        return jsonRoute(profile)(route);
      }
      return route.fallback();
    },
  );

  await page.route(
    (url) => url.pathname === '/v1/studio/projects',
    (route: Route) =>
      jsonRoute({ items: [profile], limit: 30, has_more: false, next_cursor: null })(route),
  );
  await page.route(
    (url) => url.pathname === '/v1/studio/projects/p1/tracks',
    (route: Route) => jsonRoute([resolvedTrack()])(route),
  );
  await page.route(
    (url) => url.pathname === '/v1/studio/tracks/t1',
    (route: Route) => {
      if (route.request().method() === 'GET') return jsonRoute(detail())(route);
      if (route.request().method() === 'PATCH') {
        const body = route.request().postDataJSON() as {
          caption?: string | null;
          story?: string | null;
        };
        if ('caption' in body) track.caption = body.caption ?? null;
        if ('story' in body) track.story = body.story ?? null;
        track.updated_at = new Date().toISOString();
        return jsonRoute(resolvedTrack())(route);
      }
      return route.fallback();
    },
  );
  await page.route(
    (url) => url.pathname === '/v1/studio/projects/p1/artwork',
    (route: Route) => {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON() as { asset: string };
        profile.artwork = artwork(albumAssetId, body.asset, 'project');
        profile.updated_at = new Date().toISOString();
        return jsonRoute(profile)(route);
      }
      if (route.request().method() === 'DELETE') {
        profile.artwork = null;
        profile.updated_at = new Date().toISOString();
        return jsonRoute(profile)(route);
      }
      return route.fallback();
    },
  );
  await page.route(
    (url) => url.pathname === '/v1/studio/tracks/t1/artwork',
    (route: Route) => {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON() as { asset: string };
        track.artwork = artwork(trackAssetId, body.asset, 'track');
        track.updated_at = new Date().toISOString();
        return jsonRoute(track)(route);
      }
      if (route.request().method() === 'DELETE') {
        track.artwork = null;
        track.updated_at = new Date().toISOString();
        return jsonRoute(resolvedTrack())(route);
      }
      return route.fallback();
    },
  );
  await page.route(
    (url) => url.pathname === '/v1/library/projects/p1',
    (route: Route) => {
      if (route.request().method() !== 'PATCH') return route.fallback();
      const body = route.request().postDataJSON() as { name?: string; description?: string | null };
      if (body.name !== undefined) profile.name = body.name;
      if (body.description !== undefined) profile.description = body.description;
      profile.updated_at = new Date().toISOString();
      return jsonRoute({ id: 'p1', name: profile.name, description: profile.description })(route);
    },
  );
  await page.route(
    (url) => url.pathname === '/v1/library',
    (route: Route) =>
      jsonRoute({ items: [libraryItem()], limit: 30, has_more: false, next_cursor: null })(route),
  );
  await page.route(
    (url) => url.pathname === '/v1/storage/upload',
    async (route: Route) => {
      uploads++;
      const media = artwork(trackAssetId, trackAssetRef, 'track').asset;
      return jsonRoute(
        {
          id: trackAssetId,
          filename: 'artwork-1000x1000.jpg',
          created_at: now,
          expires_at: null,
          media,
        },
        201,
      )(route);
    },
  );
  await page.route('**/v1/content/uploads/**', (route: Route) =>
    route.fulfill({ status: 200, contentType: 'image/jpeg', body: contentJpeg }),
  );
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => undefined },
    });
  });

  if (options.sunoCover) {
    const audio = {
      ...fixtureAudio('audio-cover-3'),
      version_number: 3,
      label: 'Suno master',
      is_current: true,
    };
    await page.route(
      '**/v1/integrations/suno',
      jsonRoute({
        connected: true,
        status: 'active',
        scopes: 'read',
        connected_at: now,
        can_generate: true,
      }),
    );
    await page.route(
      (url) => url.pathname === '/v1/studio/tracks/t1/audio',
      jsonRoute({ items: [audio], limit: 30, has_more: false, next_cursor: null }),
    );
    if (options.sunoCover === 'refusal') {
      await page.route(
        (url) => url.pathname.startsWith('/v1/library/assets/'),
        jsonRoute({
          media: {
            media_type: 'image',
            asset_ref: sunoCoverAssetRef,
            original: {
              url: `/v1/content/uploads/${sunoCoverAssetId}`,
              width: 1200,
              height: 800,
              content_type: 'image/jpeg',
              size_bytes: contentJpeg.byteLength,
            },
            variants: [],
          },
        }),
      );
    }
    await page.route(
      (url) => url.pathname === '/v1/studio/audio/audio-cover-3/artwork/imports/suno',
      async (route: Route) => {
        coverImports++;
        coverRequestBody = route.request().postDataJSON();
        if (options.sunoCover === 'refusal')
          return jsonRoute(
            {
              error: 'artwork_not_eligible',
              message: 'Cover must be square.',
              status_code: 422,
              detail: {
                reason: 'not_square',
                width: 1200,
                height: 800,
                content_type: 'image/jpeg',
                asset: sunoCoverAssetRef,
              },
            },
            422,
          )(route);
        track.artwork = artwork(trackAssetId, trackAssetRef, 'track');
        track.updated_at = new Date().toISOString();
        return jsonRoute(resolvedTrack())(route);
      },
    );
  }

  return {
    get uploads() {
      return uploads;
    },
    get coverImports() {
      return coverImports;
    },
    get coverRequestBody() {
      return coverRequestBody;
    },
  };
}

async function createReleaseKitTrack(page: Page): Promise<void> {
  await stubStudio(page, true, true);
  await createStudioTrack(page, { projectName: 'Suno cover import' });
}

async function expectNoSeriousAxeViolations(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    result.violations.filter((violation) =>
      ['serious', 'critical'].includes(violation.impact ?? ''),
    ),
  ).toEqual([]);
}

test('@cross-browser prepares album and track release kits', async ({
  authenticatedPage: page,
}, testInfo) => {
  await stubStudio(page, true, true);
  await page.goto('/app/studio/new');
  await page.getByLabel('Project name').fill('Track releases');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\/app\/studio\/p1$/);
  const addTrack = page.locator('#new-track-desktop, #new-track-mobile').filter({ visible: true });
  await addTrack.fill('Release track');
  await addTrack.press('Enter');
  await page
    .getByRole('link', { name: /Release track/ })
    .filter({ visible: true })
    .click();
  await expect(page).toHaveURL(/\/app\/studio\/p1\/tracks\/t1$/);

  const fixture = await installReleaseKitApi(page);
  await page.goto('/app/studio/p1');
  await expect(page.getByRole('heading', { name: 'Album art' })).toBeVisible();
  await page.getByRole('button', { name: 'Set artwork' }).click();
  let sheet = page.getByRole('dialog', { name: 'Artwork' });
  await expect(sheet.getByRole('button', { name: 'Use album-cover.jpg' })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await sheet.getByRole('button', { name: 'Use album-cover.jpg' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole('img', { name: 'Album art for Track releases' })).toBeVisible();

  await page.goto('/app/studio/p1/tracks/t1');
  await expect(page.getByRole('region', { name: 'Release kit' })).toContainText('Album art');
  await page.getByRole('button', { name: 'Change' }).click();
  sheet = page.getByRole('dialog', { name: 'Artwork' });
  await sheet.getByRole('button', { name: 'Device' }).click();
  const pngDataUrl = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 1000;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#d9485f';
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  });
  const pngBytes = Buffer.from(pngDataUrl.split(',')[1]!, 'base64');
  await sheet.getByLabel('Choose an image').setInputFiles({
    name: 'portrait.png',
    mimeType: 'image/png',
    buffer: pngBytes,
  });
  const cropper = page.getByRole('application', { name: 'Track art for Release track' });
  await expect(cropper).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await cropper.focus();
  await page.keyboard.press('+');
  await sheet.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(sheet).toHaveCount(0);
  expect(fixture.uploads).toBe(1);
  const trackKit = page.getByRole('region', { name: 'Release kit' });
  const removeTrackArt = trackKit.getByRole('button', { name: 'Remove track art' });
  await expect(removeTrackArt).toBeVisible();
  await removeTrackArt.click();
  await expect(trackKit).toContainText('Album art');

  await trackKit.getByRole('button', { name: 'Edit texts' }).click();
  const textSheet = page.getByRole('dialog', { name: 'Edit release texts' });
  await textSheet.getByLabel('Caption').fill('A caption for release');
  await textSheet.getByLabel('Story').fill('The story behind this track.');
  await textSheet.getByRole('button', { name: 'Save' }).click();
  await expect(textSheet).toHaveCount(0);
  await expect(trackKit).toContainText('The story behind this track.');
  await trackKit.getByRole('button', { name: 'Copy caption' }).click();
  await expect(trackKit.getByRole('status')).toContainText('Copied');

  const downloadMenu = trackKit
    .locator('details')
    .filter({ has: page.getByText('Download', { exact: true }) });
  await downloadMenu.locator('summary').click();
  await downloadMenu.getByRole('button', { name: 'SoundCloud JPEG' }).click();
  const saveButton = downloadMenu.getByRole('button', { name: 'Save SoundCloud JPEG' });
  await expect(saveButton).toBeVisible();
  if (testInfo.project.name === 'desktop-chrome') {
    const downloadEvent = page.waitForEvent('download');
    await saveButton.click();
    await downloadEvent;
  } else {
    await saveButton.click();
  }

  await page.goto('/app/studio/p1/settings');
  await page.getByLabel('Description').fill('The album story.');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Saved');
  await page.goto('/app/studio/p1');
  await expect(page.getByText('The album story.')).toBeVisible();
});

test('@cross-browser uses the selected Suno version cover', async ({ authenticatedPage: page }) => {
  await createReleaseKitTrack(page);
  const fixture = await installReleaseKitApi(page, { sunoCover: 'success' });
  let continueImport!: () => void;
  let notifyImportStarted!: () => void;
  const importGate = new Promise<void>((resolve) => (continueImport = resolve));
  const importStarted = new Promise<void>((resolve) => (notifyImportStarted = resolve));
  await page.route('**/v1/studio/audio/audio-cover-3/artwork/imports/suno', async (route) => {
    notifyImportStarted();
    await importGate;
    await route.fallback();
  });
  await page.goto('/app/studio/p1/tracks/t1');
  await page.getByRole('button', { name: 'Set artwork' }).click();
  const sheet = page.getByRole('dialog', { name: 'Artwork' });
  const sunoTab = sheet.getByRole('button', { name: 'Suno' });
  await expect(sunoTab).toBeVisible();
  await sunoTab.click();
  await expect(sheet.getByText('Suno master')).toBeVisible();
  await expect(sheet.getByText('Current')).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  const useCover = sheet.getByRole('button', { name: 'Use cover for version 3' });
  await useCover.focus();
  await useCover.press('Enter');
  await importStarted;
  await expect(useCover).toBeFocused();
  continueImport();
  await expect(sheet).toHaveCount(0);
  expect(fixture.coverImports).toBe(1);
  expect(fixture.coverRequestBody).toEqual({});
  const trackKit = page.getByRole('region', { name: 'Release kit' });
  await expect(trackKit.getByRole('img', { name: 'Track art for Release track' })).toBeVisible();
  await expect(trackKit).toContainText('SoundCloud size');
});

test('@cross-browser crops a refused Suno cover in the artwork sheet', async ({
  authenticatedPage: page,
}) => {
  await createReleaseKitTrack(page);
  const fixture = await installReleaseKitApi(page, { sunoCover: 'refusal' });
  await page.goto('/app/studio/p1/tracks/t1');
  await page.getByRole('button', { name: 'Set artwork' }).click();
  const sheet = page.getByRole('dialog', { name: 'Artwork' });
  await sheet.getByRole('button', { name: 'Suno' }).click();
  await sheet.getByRole('button', { name: 'Use cover for version 3' }).click();
  const cropper = page.getByRole('application', { name: 'Track art for Release track' });
  await expect(cropper).toBeVisible();
  await expect(sheet.getByRole('status')).toContainText('crop it to use it');
  await expectNoSeriousAxeViolations(page);
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toHaveCount(0);
  expect(fixture.coverImports).toBe(1);
  expect(fixture.coverRequestBody).toEqual({});
  expect(fixture.uploads).toBe(1);
  const trackKit = page.getByRole('region', { name: 'Release kit' });
  await expect(trackKit.getByRole('img', { name: 'Track art for Release track' })).toBeVisible();
});

test('@cross-browser the picker fetches the next page only after scrolling', async ({
  authenticatedPage: page,
}) => {
  await stubStudio(page, true, true);
  await page.goto('/app/studio/new');
  await page.getByLabel('Project name').fill('Picker paging');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\/app\/studio\/p1$/);
  await installReleaseKitApi(page);

  function pickerPage(pageNumber: number) {
    const items = Array.from({ length: 30 }, (_, index) => {
      const assetId = `picker-${pageNumber}-${index}`;
      const assetRef = `upload:${assetId}`;
      return {
        ...libraryItem(),
        asset_ref: assetRef,
        media: artwork(assetId, assetRef, 'project').asset,
        original_filename: `${assetId}.jpg`,
        display_filename: `${assetId}.jpg`,
      };
    });
    return items;
  }

  let libraryRequests = 0;
  await page.route(
    (url) => url.pathname === '/v1/library',
    (route) => {
      const search = new URL(route.request().url()).searchParams;
      const cursor = search.get('cursor');
      const pageNumber = cursor === 'page-2' ? 2 : cursor === 'page-3' ? 3 : 1;
      if (search.get('source') === 'upload' && search.get('media_type') === 'image') {
        libraryRequests++;
      }
      return jsonRoute({
        items: pickerPage(pageNumber),
        limit: 30,
        has_more: pageNumber < 3,
        next_cursor: pageNumber < 3 ? `page-${pageNumber + 1}` : null,
      })(route);
    },
  );

  await page.goto('/app/studio/p1');
  await page.getByRole('button', { name: 'Set artwork' }).click();
  const sheet = page.getByRole('dialog', { name: 'Artwork' });
  await expect(sheet.getByRole('button', { name: 'Use picker-1-0.jpg' })).toBeVisible();
  await page.waitForTimeout(1000);
  expect(libraryRequests).toBe(1);

  const grid = sheet.getByTestId('library-image-grid');
  await grid.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect.poll(() => libraryRequests).toBe(2);
});

test('@cross-browser a failed next page uses the default retry then waits for Try again', async ({
  authenticatedPage: page,
}) => {
  await stubStudio(page, true, true);
  await page.goto('/app/studio/new');
  await page.getByLabel('Project name').fill('Picker retry');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\/app\/studio\/p1$/);
  await installReleaseKitApi(page);

  function pickerPage(pageNumber: number) {
    return Array.from({ length: 30 }, (_, index) => {
      const assetId = `retry-${pageNumber}-${index}`;
      const assetRef = `upload:${assetId}`;
      return {
        ...libraryItem(),
        asset_ref: assetRef,
        media: artwork(assetId, assetRef, 'project').asset,
        original_filename: `${assetId}.jpg`,
        display_filename: `${assetId}.jpg`,
      };
    });
  }

  let cursorRequests = 0;
  await page.route(
    (url) => url.pathname === '/v1/library',
    (route) => {
      const cursor = new URL(route.request().url()).searchParams.get('cursor');
      if (!cursor) {
        return jsonRoute({
          items: pickerPage(1),
          limit: 30,
          has_more: true,
          next_cursor: 'page-2',
        })(route);
      }

      cursorRequests++;
      if (cursorRequests <= 2) {
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'server_error', message: 'failed', status_code: 500 }),
        });
      }

      return jsonRoute({
        items: pickerPage(2),
        limit: 30,
        has_more: false,
        next_cursor: null,
      })(route);
    },
  );

  await page.goto('/app/studio/p1');
  await page.getByRole('button', { name: 'Set artwork' }).click();
  const sheet = page.getByRole('dialog', { name: 'Artwork' });
  await expect(sheet.getByRole('button', { name: 'Use retry-1-0.jpg' })).toBeVisible();

  const grid = sheet.getByTestId('library-image-grid');
  await grid.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(sheet.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect.poll(() => cursorRequests).toBe(2);
  await page.waitForTimeout(1000);
  expect(cursorRequests).toBe(2);

  await sheet.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => cursorRequests).toBe(3);
  await expect(sheet.getByRole('button', { name: 'Use retry-2-0.jpg' })).toBeVisible();
});
