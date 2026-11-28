import { expect, test } from '../fixtures/auth.fixture';
import AxeBuilder from '@axe-core/playwright';
import { stubStudio } from './studio-fixture';

async function expectNoSeriousAxeViolations(page: import('@playwright/test').Page) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    result.violations.filter((item) => ['serious', 'critical'].includes(item.impact ?? '')),
  ).toEqual([]);
}

test(
  'starts, reviews, and adopts plan, lyrics, and revise runs with activity deep links',
  { tag: '@cross-browser' },
  async ({ authenticatedPage: page }) => {
    test.setTimeout(180_000);
    const { advanceRun } = await stubStudio(page, true, true);
    await page.goto('/app/studio/new');
    await page.getByLabel('Project name').fill('Planner run');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page).toHaveURL(/\/app\/studio\/p1$/);
    const newTrack = page.getByPlaceholder('New track').filter({ visible: true });
    await newTrack.fill('Song');
    await newTrack.press('Enter');
    await page.getByRole('link', { name: /Song/ }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/app\/studio\/p1\/tracks\/t1$/);

    await expect(page.getByRole('button', { name: 'AI' })).toBeVisible();
    await page.getByRole('button', { name: 'AI' }).click();
    await expect(page.getByRole('dialog', { name: 'Plan with AI' })).toBeVisible();
    await expectNoSeriousAxeViolations(page);
    const brief = page.getByLabel('Brief');
    await brief.fill('A warm, cinematic song about finding home');
    await page.getByRole('button', { name: 'Plan with AI', exact: true }).last().click();

    const runs = page.getByRole('region', { name: 'AI runs' });
    await expect(runs.getByText(/Queued/u)).toBeVisible();
    await advanceRun('run-1', 'running');
    await expect.poll(async () => runs.getByText(/Drafting/u).count()).toBeGreaterThan(0);
    await advanceRun('run-1', 'succeeded');
    await expect.poll(async () => runs.getByText(/Succeeded/u).count()).toBeGreaterThan(0);
    await runs.getByRole('button', { name: 'View result' }).click();
    await expect(page.getByRole('heading', { name: 'Run result' })).toBeVisible();
    await expect(page.getByText('fixture plan')).toBeVisible();
    await page.getByRole('button', { name: 'Use this plan' }).click();
    await expect(page.getByRole('button', { name: 'Write lyrics with AI' })).toBeVisible();

    await page.getByRole('button', { name: 'Write lyrics with AI' }).click();
    await expect(page.getByRole('button', { name: 'Lyrics', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.getByLabel('Language tag').fill('en');
    await page.getByRole('button', { name: 'Write lyrics', exact: true }).click();
    const lyricsRun = page.locator('[data-run-id="run-2"]');
    await expect.poll(async () => lyricsRun.getByText(/Queued/u).count()).toBeGreaterThan(0);
    await advanceRun('run-2', 'running');
    await expect.poll(async () => lyricsRun.getByText(/Drafting/u).count()).toBeGreaterThan(0);
    await advanceRun('run-2', 'succeeded');
    await expect.poll(async () => lyricsRun.getByText(/Succeeded/u).count()).toBeGreaterThan(0);

    await lyricsRun.getByRole('button', { name: 'View result' }).click();
    const lyricsResult = page.getByRole('dialog', { name: 'Run result' });
    await expect(lyricsResult.getByText('A generated fixture line')).toBeVisible();
    await expect(
      lyricsResult.getByText('This line missed the requested syllable range.'),
    ).toBeVisible();
    await lyricsResult.getByRole('button', { name: 'Use these lyrics' }).click();
    await expect(lyricsResult.getByRole('button', { name: 'Current' })).toBeDisabled();
    await lyricsResult.getByRole('button', { name: 'Close' }).click();

    await page.getByRole('button', { name: 'AI' }).click();
    await page.getByRole('button', { name: 'Revise', exact: true }).click();
    const wholeSection = page.getByRole('button', { name: 'Whole section' }).first();
    await wholeSection.click();
    await expect(wholeSection).toHaveAttribute('aria-pressed', 'true');
    const sectionLines = page.getByRole('button', { name: 'Select line 1' });
    await expect(sectionLines.first()).toBeDisabled();
    // Real keys: a line toggle works without a pointer.
    await sectionLines.nth(1).press('Enter');
    await expect(sectionLines.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await sectionLines.nth(1).press('Space');
    await expect(sectionLines.nth(1)).toHaveAttribute('aria-pressed', 'false');
    await sectionLines.nth(1).press('Space');
    await expect(sectionLines.nth(1)).toHaveAttribute('aria-pressed', 'true');
    const selectionBar = page.getByRole('complementary', { name: 'Revision targets' });
    await expect(selectionBar).toContainText('Sections: 1 · Lines: 1');
    const viewportWidth = await page.evaluate(() => window.innerWidth);
    if (viewportWidth < 768) {
      const safeAreaPosition = await selectionBar.evaluate((element) => ({
        position: getComputedStyle(element).position,
        bottom: Number.parseFloat(getComputedStyle(element).bottom),
      }));
      expect(safeAreaPosition.position).toBe('fixed');
      expect(safeAreaPosition.bottom).toBeGreaterThanOrEqual(56);
    }
    await page.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByText('Sections: 1 · Lines: 1')).toBeVisible();
    await page.getByRole('button', { name: 'Change targets' }).click();
    await expect(page.getByRole('button', { name: 'Whole section' }).first()).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(sectionLines.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByLabel('Revision instruction').fill('Make the verse more hopeful');
    await page.getByRole('button', { name: 'Revise', exact: true }).last().click();
    const reviseRun = page.locator('[data-run-id="run-3"]');
    await expect.poll(async () => reviseRun.getByText(/Queued/u).count()).toBeGreaterThan(0);
    await advanceRun('run-3', 'running');
    await expect.poll(async () => reviseRun.getByText(/Drafting/u).count()).toBeGreaterThan(0);
    await advanceRun('run-3', 'succeeded');
    await expect.poll(async () => reviseRun.getByText(/Succeeded/u).count()).toBeGreaterThan(0);
    await reviseRun.getByRole('button', { name: 'View result' }).click();
    const reviseResult = page.getByRole('dialog', { name: 'Run result' });
    await expect(reviseResult.getByText('A generated fixture line')).toBeVisible();
    await expect(
      reviseResult.getByText('This line missed the requested syllable range.'),
    ).toBeVisible();
    await reviseResult.getByRole('button', { name: 'Use these lyrics' }).click();
    await reviseResult.getByRole('button', { name: 'Close' }).click();

    await page.getByRole('button', { name: 'Activity, 0 unread' }).click();
    const activity = page.getByRole('dialog', { name: 'Activity' });
    const reviseActivity = activity.getByRole('link', { name: /Revise ready · Song/ });
    await expect(reviseActivity).toBeVisible();
    await expect(activity.getByRole('link', { name: /Lyrics ready · Song/ })).toBeVisible();
    await expect(activity.getByRole('button', { name: 'Clear' })).toBeVisible();
    await expectNoSeriousAxeViolations(page);
    await reviseActivity.click();
    await expect(page).toHaveURL(/\?run=run-3/);
    await expect(page.getByRole('dialog', { name: 'Run result' })).toBeVisible();
    await page
      .getByRole('dialog', { name: 'Run result' })
      .getByRole('button', { name: 'Close' })
      .click();
  },
);

test(
  'a run that finishes while you are on another page shows a toast and an unread Activity entry',
  { tag: '@cross-browser' },
  async ({ authenticatedPage: page }) => {
    const { advanceRun } = await stubStudio(page, true, true);
    await page.goto('/app/studio/new');
    await page.getByLabel('Project name').fill('Planner away');
    await page.getByRole('button', { name: 'Create project' }).click();
    await expect(page).toHaveURL(/\/app\/studio\/p1$/);
    const newTrack = page.getByPlaceholder('New track').filter({ visible: true });
    await newTrack.fill('Song');
    await newTrack.press('Enter');
    await page.getByRole('link', { name: /Song/ }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/app\/studio\/p1\/tracks\/t1$/);

    await page.getByRole('button', { name: 'AI' }).click();
    await page.getByLabel('Brief').fill('A song that finishes while nobody is watching');
    await page.getByRole('button', { name: 'Plan with AI', exact: true }).last().click();
    await expect(page.getByRole('region', { name: 'AI runs' }).getByText(/Queued/u)).toBeVisible();

    // Navigate inside the app: a reload would drop the cached run. Desktop reaches the project
    // page through Studio home; mobile has a back link.
    if ((page.viewportSize()?.width ?? 0) < 768) {
      await page.getByRole('link', { name: 'Back to project' }).click();
    } else {
      await page.locator('header').getByRole('link', { name: 'Studio', exact: true }).click();
      await page
        .getByRole('link', { name: /Planner away/ })
        .filter({ visible: true })
        .click();
    }
    await expect(page).toHaveURL(/\/app\/studio\/p1$/);
    await expect(page.getByRole('region', { name: 'AI runs' })).toHaveCount(0);
    await advanceRun('run-1', 'succeeded');

    // The stream is unavailable here and no run view is mounted, so only the session's 5 s
    // watcher can find this out.
    await expect
      .poll(async () => page.getByText('Plan ready · Song', { exact: true }).count(), {
        timeout: 20_000,
      })
      .toBeGreaterThan(0);
    const bell = page.getByRole('button', { name: 'Activity, 1 unread' });
    await expect.poll(async () => bell.count()).toBe(1);

    await bell.click();
    await page
      .getByRole('dialog', { name: 'Activity' })
      .getByRole('link', { name: /Plan ready · Song/ })
      .click();

    await expect(page).toHaveURL(/\/app\/studio\/p1\/tracks\/t1\?run=run-1$/);
    const result = page.getByRole('dialog', { name: 'Run result' });
    await expect(result.getByText('fixture plan')).toBeVisible();
  },
);

test('content policy failures name, archive, and unpin the reported memory', async ({
  authenticatedPage: page,
}) => {
  const { advanceRun } = await stubStudio(page, true, true, true, true);
  await page.goto('/app/studio/new');
  await page.getByLabel('Project name').fill('Planner refusal');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\/app\/studio\/p1$/);
  const newTrack = page.getByPlaceholder('New track').filter({ visible: true });
  await newTrack.fill('Song');
  await newTrack.press('Enter');
  await page.getByRole('link', { name: /Song/ }).filter({ visible: true }).click();
  await expect(page.getByRole('button', { name: 'AI' })).toBeVisible();
  await page.getByRole('button', { name: 'AI' }).click();
  await page.locator('#run-memory-memory-1').check();
  await page.getByLabel('Brief').fill('A brief that references the pinned memory');
  await page.getByRole('button', { name: 'Plan with AI', exact: true }).last().click();

  const run = page.locator('[data-run-id="run-1"]');
  await expect(run.getByText(/Queued/u)).toBeVisible();
  await advanceRun('run-1', 'failed', {
    error_code: 'content_policy_refused',
    error_detail: { memory_ids: ['memory-1'] },
  });
  await expect.poll(async () => run.getByText(/Failed/u).count()).toBeGreaterThan(0);
  await run.getByRole('button', { name: 'Details' }).click();
  const result = page.getByRole('dialog', { name: 'Run result' });
  await expect(result.getByText('Family memory')).toBeVisible();
  await expect(
    result.getByText(
      'The model named these entries as possible causes. They may not be the only cause.',
    ),
  ).toBeVisible();
  await result.getByRole('button', { name: 'Unpin' }).click();
  await result.getByRole('button', { name: 'Archive' }).click();
  await expect(result.getByText('Archived')).toBeVisible();
  await result.getByRole('button', { name: 'Close' }).click();
  await run.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('No active memories yet.')).toBeVisible();
  await expect(page.getByText('This pinned memory is no longer active or available.')).toHaveCount(
    0,
  );
});

test('hides planner actions when the runs probe returns not found', async ({
  authenticatedPage: page,
}) => {
  await stubStudio(page, true, true, false);
  await page.goto('/app/studio/new');
  await page.getByLabel('Project name').fill('Planner unavailable');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL(/\/app\/studio\/p1$/);
  const newTrack = page.getByPlaceholder('New track').filter({ visible: true });
  await newTrack.fill('Song');
  await newTrack.press('Enter');
  await page.getByRole('link', { name: /Song/ }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/app\/studio\/p1\/tracks\/t1$/);
  await expect(page.getByRole('button', { name: 'AI' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'AI runs' })).toHaveCount(0);
});
