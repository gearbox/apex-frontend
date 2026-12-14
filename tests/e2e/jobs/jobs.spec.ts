import { test, expect } from '../fixtures/auth.fixture';
import { jsonRoute } from '../helpers/api';

const mockJob = {
  id: 'job_e2e_001',
  name: 'Sunset mountains',
  status: 'completed',
  provider: 'grok',
  model: 'grok-imagine-image',
  generation_type: 't2i',
  prompt: 'A beautiful sunset over mountains',
  created_at: '2025-01-01T00:00:00Z',
  completed_at: '2025-01-01T00:01:00Z',
  started_at: '2025-01-01T00:00:05Z',
  outputs: [
    {
      id: 'out_001',
      output_index: 0,
      media: {
        media_type: 'image',
        original: {
          url: '/v1/content/outputs/out_001',
          width: 1024,
          height: 1024,
          content_type: 'image/jpeg',
          size_bytes: 102400,
        },
        variants: [],
      },
    },
  ],
  token_cost: 10,
};

const mockListResponse = { items: [mockJob], limit: 20, has_more: false, next_cursor: null };

// Use URL predicate to match /v1/jobs with any query params (e.g. ?limit=20&cursor=...)
const isJobsList = (url: URL) => url.pathname === '/v1/jobs';
const isJobDetail = (id: string) => (url: URL) => url.pathname === `/v1/jobs/${id}`;

test.describe('Jobs list page', () => {
  test('1. Renders job card for completed job', async ({ authenticatedPage: page }) => {
    await page.route(isJobsList, jsonRoute(mockListResponse));
    await page.goto('/app/jobs');

    await expect(page.getByText('Sunset mountains')).toBeVisible({ timeout: 5000 });
    // Target the status badge <span> specifically (not the timing <dt>)
    await expect(page.locator('span').filter({ hasText: /^Completed$/ })).toBeVisible();
  });

  test('2. Empty state is shown when no jobs', async ({ authenticatedPage: page }) => {
    await page.route(
      isJobsList,
      jsonRoute({ items: [], limit: 20, has_more: false, next_cursor: null }),
    );
    await page.goto('/app/jobs');

    await expect(page.getByText('No jobs yet')).toBeVisible({ timeout: 5000 });
    await expect(page.getByRole('link', { name: /Start generating/i })).toBeVisible();
  });

  test('3. Clicking a job card navigates to detail page', async ({ authenticatedPage: page }) => {
    await page.route(isJobsList, jsonRoute(mockListResponse));
    await page.route(isJobDetail('job_e2e_001'), jsonRoute(mockJob));
    await page.goto('/app/jobs');

    await page.getByText('Sunset mountains').click();
    await expect(page).toHaveURL(/\/app\/jobs\/job_e2e_001/, { timeout: 5000 });
  });
});

test.describe('Job detail page', () => {
  test('reports the current job with the generation category', async ({
    authenticatedPage: page,
  }) => {
    let submitted: Record<string, unknown> | undefined;
    await page.route(isJobDetail('job_e2e_001'), jsonRoute(mockJob));
    await page.route('**/v1/feedback', async (route) => {
      submitted = (await route.request().postDataJSON()) as Record<string, unknown>;
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          id: '55555555-5555-4555-8555-555555555555',
          status: 'open',
          created_at: '2026-09-30T12:00:00Z',
        }),
      });
    });
    await page.goto('/app/jobs/job_e2e_001');

    await page.getByRole('button', { name: 'Report problem', exact: true }).click();
    const feedback = page.getByRole('dialog', { name: 'Report a problem' });
    await expect(feedback.getByLabel('What is this about?')).toHaveValue('generation');
    await feedback.getByLabel('What happened?').fill('The generation result is incomplete.');
    await feedback.getByRole('button', { name: 'Send report' }).click();

    await expect(feedback.getByText('Thanks — we got your report.')).toBeVisible();
    expect(submitted).toMatchObject({ category: 'generation', job_id: 'job_e2e_001' });
  });

  test('4. Detail page renders all sections for a completed job', async ({
    authenticatedPage: page,
  }) => {
    await page.route(isJobDetail('job_e2e_001'), jsonRoute(mockJob));
    await page.goto('/app/jobs/job_e2e_001');

    await expect(page.getByText('Sunset mountains')).toBeVisible({ timeout: 5000 });
    await expect(page.getByText('A beautiful sunset over mountains')).toBeVisible();
    // Target the status badge <span> specifically (not the timing <dt>)
    await expect(page.locator('span').filter({ hasText: /^Completed$/ })).toBeVisible();
    const tokenCostRow = page.getByText('Token cost', { exact: true }).locator('..');
    await expect(tokenCostRow.getByText('10', { exact: true })).toBeVisible();
  });

  test('5. Not-found state for missing job', async ({ authenticatedPage: page }) => {
    await page.route(isJobDetail('missing_job'), (route) =>
      route.fulfill({ status: 404, body: JSON.stringify({ detail: 'Not found' }) }),
    );
    await page.goto('/app/jobs/missing_job');

    await expect(page.getByText('Job not found')).toBeVisible({ timeout: 5000 });
  });

  test('6. "Try again" button pre-fills create page prompt for failed job', async ({
    authenticatedPage: page,
  }) => {
    const failedJob = { ...mockJob, status: 'failed', error: 'Provider timeout', outputs: [] };
    await page.route(isJobDetail('job_e2e_001'), jsonRoute(failedJob));
    await page.goto('/app/jobs/job_e2e_001');

    const tryAgainLink = page.getByRole('link', { name: 'Try again' });
    await expect(tryAgainLink).toBeVisible({ timeout: 5000 });
    const href = await tryAgainLink.getAttribute('href');
    expect(href).toContain('/app/create?prompt=');
    expect(href).toContain(encodeURIComponent(mockJob.prompt));
  });
});
