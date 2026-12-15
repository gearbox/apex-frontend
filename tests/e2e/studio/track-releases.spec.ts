import AxeBuilder from '@axe-core/playwright';
import type { Page, Route } from '@playwright/test';
import { test, expect } from '../fixtures/auth.fixture';
import { jsonRoute } from '../helpers/api';
import { stubStudio } from './studio-fixture';

const now = new Date().toISOString();
const audio = {
  id: 'audio-t1-2',
  track_id: 't1',
  version_number: 2,
  label: 'Final mix',
  origin: 'upload',
  external: null,
  asset: {
    media_type: 'audio',
    original: {
      url: '/v1/content/uploads/audio-t1-2',
      width: null,
      height: null,
      content_type: 'audio/wav',
      size_bytes: 480_044,
      duration_ms: 30_000,
    },
    variants: [],
    asset_ref: 'upload:audio-t1-2',
  },
  duration_ms: 30_000,
  plan_version_id: null,
  lyrics_version_id: null,
  is_current: true,
  current_timeline_id: null,
  timeline_count: 0,
  current_storyboard_id: null,
  storyboard_count: 0,
  timeline_complete: null,
  created_at: now,
  updated_at: now,
};
const previousAudio = {
  ...audio,
  id: 'audio-t1-1',
  version_number: 1,
  label: 'Earlier take',
  is_current: false,
  asset: {
    ...audio.asset,
    original: { ...audio.asset.original, url: '/v1/content/uploads/audio-t1-1' },
    asset_ref: 'upload:audio-t1-1',
  },
};

type Release = {
  id: string;
  track_id: string;
  destination: string;
  label: string | null;
  url: string | null;
  released_on: string | null;
  audio: { id: string; version_number: number; label: string | null } | null;
  external_id: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
};

async function createTrack(page: Page) {
  await page.goto('/app/studio/new');
  await page.getByLabel('Project name').fill('Track releases');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\/app\/studio\/p1$/);
  const input = page.locator('#new-track-desktop, #new-track-mobile').filter({ visible: true });
  await input.fill('Release track');
  await input.press('Enter');
  await page
    .getByRole('link', { name: /Release track/ })
    .filter({ visible: true })
    .click();
  await expect(page).toHaveURL(/\/app\/studio\/p1\/tracks\/t1$/);
}

async function installReleaseApi(page: Page) {
  let audioExists = true;
  let previousAudioExists = true;
  let currentAudioId: string | null = audio.id;
  const releases: Release[] = [];
  let nextId = 1;

  const getAudios = () =>
    [audioExists ? audio : null, previousAudioExists ? previousAudio : null]
      .filter((item) => item !== null)
      .map((item) => ({ ...item, is_current: item.id === currentAudioId }));

  const trackDetail = () => ({
    id: 't1',
    library_project_id: 'p1',
    position: 0,
    title: 'Release track',
    current_plan_version_id: null,
    current_lyrics_version_id: null,
    current_audio_version_id: currentAudioId,
    created_at: now,
    updated_at: now,
    current_plan: null,
    current_lyrics: null,
    current_audio: getAudios().find((item) => item.id === currentAudioId) ?? null,
  });

  await page.route('**/v1/studio/tracks/t1', (route: Route) =>
    route.request().method() === 'GET' ? jsonRoute(trackDetail())(route) : route.fallback(),
  );
  await page.route('**/v1/studio/tracks/t1/audio**', (route: Route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    return jsonRoute({
      items: getAudios(),
      limit: 30,
      has_more: false,
      next_cursor: null,
    })(route);
  });
  await page.route('**/v1/studio/tracks/t1/current', async (route: Route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    const body = route.request().postDataJSON() as { audio_version_id?: string | null };
    currentAudioId = body.audio_version_id ?? null;
    return jsonRoute({
      id: 't1',
      library_project_id: 'p1',
      position: 0,
      title: 'Release track',
      current_plan_version_id: null,
      current_lyrics_version_id: null,
      current_audio_version_id: currentAudioId,
      created_at: now,
      updated_at: new Date().toISOString(),
    })(route);
  });
  await page.route('**/v1/studio/tracks/t1/releases', async (route: Route) => {
    if (route.request().method() === 'GET') {
      return jsonRoute({
        items: [...releases].sort((a, b) =>
          (b.released_on ?? '').localeCompare(a.released_on ?? ''),
        ),
      })(route);
    }
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      const audioId = typeof body.audio_version_id === 'string' ? body.audio_version_id : null;
      const created: Release = {
        id: `release-${nextId++}`,
        track_id: 't1',
        destination: String(body.destination),
        label: typeof body.label === 'string' ? body.label : null,
        url: typeof body.url === 'string' ? body.url : null,
        released_on: typeof body.released_on === 'string' ? body.released_on : null,
        audio: audioId
          ? (getAudios()
              .map((item) => ({
                id: item.id,
                version_number: item.version_number,
                label: item.label,
              }))
              .find((item) => item.id === audioId) ?? null)
          : null,
        external_id: null,
        note: typeof body.note === 'string' ? body.note : null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      releases.push(created);
      return jsonRoute(created, 201)(route);
    }
    return route.fallback();
  });
  await page.route('**/v1/studio/releases/release-*', async (route: Route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1);
    const index = releases.findIndex((release) => release.id === id);
    if (index < 0) {
      return jsonRoute(
        { error: 'release_not_found', message: 'missing', status_code: 404 },
        404,
      )(route);
    }
    if (route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      const updated = { ...releases[index]!, updated_at: new Date().toISOString() };
      if ('destination' in body) updated.destination = String(body.destination);
      if ('label' in body) updated.label = typeof body.label === 'string' ? body.label : null;
      if ('url' in body) updated.url = typeof body.url === 'string' ? body.url : null;
      if ('released_on' in body)
        updated.released_on = typeof body.released_on === 'string' ? body.released_on : null;
      if ('note' in body) updated.note = typeof body.note === 'string' ? body.note : null;
      if ('audio_version_id' in body) {
        updated.audio =
          typeof body.audio_version_id === 'string'
            ? (getAudios()
                .map((item) => ({
                  id: item.id,
                  version_number: item.version_number,
                  label: item.label,
                }))
                .find((item) => item.id === body.audio_version_id) ?? null)
            : null;
      }
      releases[index] = updated;
      return jsonRoute(updated)(route);
    }
    if (route.request().method() === 'DELETE') {
      releases.splice(index, 1);
      return route.fulfill({ status: 204 });
    }
    return route.fallback();
  });
  await page.route('**/v1/studio/audio/audio-t1-*', async (route: Route) => {
    if (route.request().method() !== 'DELETE') return route.fallback();
    const id = new URL(route.request().url()).pathname.split('/').at(-1);
    if (releases.some((release) => release.audio?.id === id)) {
      return jsonRoute(
        {
          error: 'audio_version_is_released',
          message: 'This version is linked to a release.',
          status_code: 409,
        },
        409,
      )(route);
    }
    if (id === audio.id) audioExists = false;
    if (id === previousAudio.id) previousAudioExists = false;
    if (currentAudioId === id) currentAudioId = null;
    return route.fulfill({ status: 204 });
  });
}

test('@cross-browser adds and edits releases, then unlinks and deletes released audio', async ({
  authenticatedPage: page,
}) => {
  await stubStudio(page, true, true);
  await installReleaseApi(page);
  await createTrack(page);

  const releasesSection = page.getByRole('region', { name: 'Releases' });
  await expect(releasesSection.getByText('Not released yet.')).toBeVisible();
  await releasesSection.getByRole('button', { name: 'Add release' }).click();
  let sheet = page.getByRole('dialog', { name: 'Add release' });
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    axe.violations.filter((violation) => ['serious', 'critical'].includes(violation.impact ?? '')),
  ).toEqual([]);

  await expect(sheet.getByLabel('Audio version')).toHaveValue('audio-t1-2');
  await sheet.getByLabel('Link').fill('https://soundcloud.com/example/release-track');
  await sheet.locator('input[type="date"]').fill('2026-12-14');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toHaveCount(0);
  const soundcloudRow = releasesSection.locator('li').filter({ hasText: 'SoundCloud' });
  await expect(soundcloudRow).toContainText('v2 · Final mix');

  await soundcloudRow.getByRole('button', { name: /Actions for .* release/ }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  sheet = page.getByRole('dialog', { name: 'Edit release' });
  await sheet.locator('input[type="date"]').fill('2026-12-13');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toHaveCount(0);

  await releasesSection.getByRole('button', { name: 'Add release' }).click();
  sheet = page.getByRole('dialog', { name: 'Add release' });
  await sheet.getByLabel('Destination').selectOption('offline');
  await expect(sheet.getByLabel('Link')).toHaveCount(0);
  await sheet.getByLabel('Label').fill('Local archive');
  await sheet.getByLabel('Audio version').selectOption('');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toHaveCount(0);
  const offlineRow = releasesSection.locator('li').filter({ hasText: 'Local archive' });
  await expect(offlineRow).toBeVisible();

  await page.getByRole('button', { name: 'All versions (2)' }).click();
  const previousAudioRow = page.locator('#track-audio-row-audio-t1-1');
  await previousAudioRow.locator('[data-audio-menu]').click();
  await page.getByRole('menuitem', { name: 'Make current' }).click();
  const audioRow = page.locator('#track-audio-row-audio-t1-2');
  await expect(audioRow).not.toContainText('Current');
  await audioRow.locator('[data-audio-menu]').click();
  await page.getByRole('menuitem', { name: 'Delete audio version' }).click();
  let deleteAudioDialog = page.getByRole('dialog', { name: 'Delete audio version' });
  await deleteAudioDialog.getByRole('button', { name: 'Delete' }).click();
  await expect(
    page.getByText('This version is linked to a release. Remove the link in Releases first.'),
  ).toBeVisible();
  await expect(deleteAudioDialog).toBeVisible();
  await deleteAudioDialog.getByRole('button', { name: 'Cancel' }).click();

  await soundcloudRow.getByRole('button', { name: /Actions for .* release/ }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  sheet = page.getByRole('dialog', { name: 'Edit release' });
  await sheet.getByLabel('Audio version').selectOption('');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(soundcloudRow.getByText('Released')).toHaveCount(0);

  await audioRow.locator('[data-audio-menu]').click();
  await page.getByRole('menuitem', { name: 'Delete audio version' }).click();
  deleteAudioDialog = page.getByRole('dialog', { name: 'Delete audio version' });
  await deleteAudioDialog.getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('#track-audio-row-audio-t1-2')).toHaveCount(0);

  await offlineRow.getByRole('button', { name: /Actions for .* release/ }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  const deleteReleaseDialog = page.getByRole('dialog', { name: 'Delete release?' });
  await expect(deleteReleaseDialog).toContainText('The track and its audio stay.');
  await deleteReleaseDialog.getByRole('button', { name: 'Delete' }).click();
  await expect(offlineRow).toHaveCount(0);
});

test('unsaved release changes survive Back and reload', async ({ authenticatedPage: page }) => {
  await stubStudio(page, true, true);
  await installReleaseApi(page);
  await createTrack(page);

  const releasesSection = page.getByRole('region', { name: 'Releases' });
  await releasesSection.getByRole('button', { name: 'Add release' }).click();
  let sheet = page.getByRole('dialog', { name: 'Add release' });
  await sheet.getByLabel('Link').fill('https://soundcloud.com/example/guarded-release');
  await sheet.locator('input[type="date"]').fill('2026-12-10');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toHaveCount(0);

  const row = releasesSection.locator('li').filter({ hasText: 'SoundCloud' });
  await row.getByRole('button', { name: /Actions for .* release/ }).click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  sheet = page.getByRole('dialog', { name: 'Edit release' });
  const date = sheet.locator('input[type="date"]');
  await date.fill('2026-12-11');

  const trackUrl = page.url();
  const beforeUnloadPromise = page.waitForEvent('dialog');
  void page.reload().catch(() => null);
  const beforeUnload = await beforeUnloadPromise;
  expect(beforeUnload.type()).toBe('beforeunload');
  await beforeUnload.dismiss();
  await expect(page).toHaveURL(trackUrl);
  await expect(date).toHaveValue('2026-12-11');

  const backPromise = page.goBack();
  await expect(page.getByRole('dialog', { name: 'Discard changes?' })).toBeVisible();
  await expect(page).toHaveURL(trackUrl);
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await backPromise;
  await expect(page).toHaveURL(/\/app\/studio\/p1$/);
});
