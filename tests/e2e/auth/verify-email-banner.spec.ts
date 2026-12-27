import { test, expect } from '../fixtures/auth.fixture';

const profile = {
  id: 'usr_e2e_001',
  email: 'e2e@example.com',
  display_name: 'E2E User',
  subscription_tier: 'free',
  email_verified: false,
  has_password: true,
  is_active: true,
  locale: 'en',
  created_at: '2025-01-01T00:00:00Z',
  updated_at: '2025-01-01T00:00:00Z',
};

test('@cross-browser the banner leaves the Create button free and goes once the email is verified', async ({
  authenticatedPage: page,
}) => {
  let verified = false;
  await page.route('**/v1/users/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ...profile, email_verified: verified }),
    }),
  );
  await page.route('**/v1/billing/signup-bonus', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ tokens: 300 }),
    }),
  );

  await page.goto('/create');
  const banner = page.getByRole('status').filter({ hasText: 'Current offer: 300.' });
  await expect(banner).toBeVisible();

  // The mobile button bar is pinned above the bottom tabs, where nothing else may be.
  const button = page.getByRole('button', { name: /generate/i }).filter({ visible: true });
  const [bannerBox, buttonBox] = [await banner.boundingBox(), await button.boundingBox()];
  expect(bannerBox!.y + bannerBox!.height).toBeLessThanOrEqual(buttonBox!.y);

  verified = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(banner).toBeHidden();
});
