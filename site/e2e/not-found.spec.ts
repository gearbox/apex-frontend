import { expect, test } from '@playwright/test';
import { copy } from '../src/lib/content/en';

test('the 404 page has its styles, at any depth', async ({ page }) => {
  await page.goto('/404', { waitUntil: 'networkidle' });
  const heading = page.getByRole('heading', { level: 1, name: copy.notFound.title });
  await expect(heading).toHaveCSS('color', 'rgb(236, 231, 221)');
  await expect(heading).toHaveCSS('font-family', /Syne/);
  await expect(page.getByRole('link', { name: copy.notFound.back })).toHaveAttribute('href', '/');

  // The host serves this file for `/any/nested/url`, where a relative address would break.
  const addresses = await page
    .locator('link[href], script[src]')
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('href') ?? node.getAttribute('src')!),
    );
  expect(addresses.length).toBeGreaterThan(0);
  expect(addresses.filter((address) => !/^(\/|data:)/.test(address))).toEqual([]);
});
