import { expect, test } from '@playwright/test';
import { jsonRoute } from '../helpers/api';

const tokenResponse = {
  access_token: 'e2e-access-token',
  refresh_token: 'e2e-refresh-token',
  token_type: 'bearer',
  expires_in: 900,
  expires_at: new Date(Date.now() + 900_000).toISOString(),
  content_cookie_expires_at: new Date(Date.now() + 86_400_000).toISOString(),
};

const userProfile = {
  id: 'usr_e2e_001',
  email: 'e2e@example.com',
  display_name: 'E2E User',
  subscription_tier: 'free',
  email_verified: true,
  has_password: true,
  created_at: '2025-01-01T00:00:00Z',
  updated_at: '2025-01-01T00:00:00Z',
};

test.describe('Stripe return @cross-browser', () => {
  test('keeps the billing success query through login and handles the return', async ({ page }) => {
    let loginAnswered = false;
    await page.route('**/v1/auth/refresh', (route) =>
      loginAnswered
        ? jsonRoute(tokenResponse)(route)
        : jsonRoute({ error: 'no_token' }, 401)(route),
    );
    await page.route('**/v1/auth/login', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(tokenResponse),
      });
      loginAnswered = true;
    });
    await page.route('**/v1/users/me', jsonRoute(userProfile));
    await page.route(
      '**/v1/auth/content-cookie',
      jsonRoute({ expires_at: new Date(Date.now() + 3_600_000).toISOString() }),
    );
    await page.route('**/v1/events/sse-ticket', (route) => route.fulfill({ status: 503 }));
    await page.route('**/v1/legal/current', jsonRoute({ documents: [] }));
    await page.route(
      '**/v1/billing/balance',
      jsonRoute({ account_id: 'acc_001', account_type: 'personal', balance: 500 }),
    );
    await page.route('**/v1/billing/pricing', jsonRoute([]));
    await page.route(
      '**/v1/billing/providers',
      jsonRoute([{ provider: 'stripe', display_order: 0 }]),
    );
    await page.route('**/v1/billing/currencies', jsonRoute([]));
    await page.route(
      '**/v1/billing/transactions**',
      jsonRoute({ items: [], limit: 20, has_more: false, next_cursor: null }),
    );

    await page.goto('/billing?success=true');
    await expect(page).toHaveURL(/\/login\?redirect=%2Fbilling%3Fsuccess%3Dtrue$/);

    await page.getByLabel('Email').fill('e2e@example.com');
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page).toHaveURL('/billing?success=true');
    await expect(page.getByRole('status').filter({ hasText: 'Payment submitted' })).toBeVisible();
  });
});
