import { test, expect } from '../fixtures/auth.fixture';
import { jsonRoute } from '../helpers/api';

const id = 'a0000000-0000-4000-8000-000000000001';
const asset = {
  asset_ref: `output:${id}`,
  source: 'output',
  media: {
    media_type: 'image',
    original: {
      url: `/v1/content/outputs/${id}`,
      width: 1024,
      height: 1024,
      content_type: 'image/jpeg',
      size_bytes: 1000,
    },
    variants: [],
  },
  created_at: '2025-01-01T00:00:00Z',
  expires_at: '2027-07-01T00:00:00Z',
  display_title: 'Lighthouse',
  original_filename: null,
  is_favorite: false,
  duration_ms: null,
  job_id: 'job_1',
  output_count: 1,
  model: 'grok-imagine-image',
  generation_type: 't2i',
  available_actions: ['download', 'favorite', 'rename', 'delete'],
  tags: [],
};
const detail = {
  ...asset,
  prompt: 'A lighthouse',
  negative_prompt: null,
  provider: 'grok',
  aspect_ratio: '1:1',
  token_cost: 1,
  completed_at: null,
  lineage: null,
  descendants: { job_count: 0, frame_count: 0 },
};

test('an error toast stays visible above an open sheet @cross-browser', async ({
  authenticatedPage: page,
}) => {
  await page.route('**/v1/providers', jsonRoute({ providers: [], user_context: null }));
  await page.route(
    (url) => url.pathname === '/v1/library',
    jsonRoute({ items: [asset], limit: 20, has_more: false, next_cursor: null }),
  );
  await page.route('**/v1/library/assets/**', (route) =>
    route.request().method() === 'GET'
      ? jsonRoute(detail)(route)
      : jsonRoute({ error: 'internal_error', message: 'x', status_code: 500 }, 500)(route),
  );
  await page.goto('/library');
  await page.getByRole('button', { name: 'Lighthouse' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Asset details' });
  await sheet
    .getByRole('button', { name: /rename/i })
    .first()
    .click();
  await sheet.getByRole('textbox').first().fill('Tower');
  await page.keyboard.press('Enter');

  const toast = page.getByRole('alert').filter({ hasText: 'Something went wrong' });
  await expect(toast).toBeVisible();
  // toBeVisible ignores stacking, so ask what is painted at the toast's centre.
  await expect
    .poll(() =>
      toast.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return element.contains(
          document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2),
        );
      }),
    )
    .toBe(true);
});
