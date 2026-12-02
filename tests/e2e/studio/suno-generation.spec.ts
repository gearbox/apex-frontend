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

test('@cross-browser submits the snapshotted current pair with an idempotency key', async ({
  authenticatedPage: page,
}) => {
  await stubStudio(page, true, true);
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
      voice_id: submittedBody.voice_id ?? null,
      voice_source: 'none',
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
