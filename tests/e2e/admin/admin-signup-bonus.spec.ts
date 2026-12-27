import { test, expect } from '../fixtures/auth.fixture';

const superadminProfile = {
  id: 'usr_bonus_admin',
  email: 'bonus-admin@example.com',
  display_name: 'Bonus Admin',
  role: 'superadmin',
  subscription_tier: 'free',
  email_verified: true,
  has_password: true,
  is_active: true,
  locale: 'en',
  created_at: '2025-01-01T00:00:00Z',
  updated_at: '2025-01-01T00:00:00Z',
};

test('@cross-browser a superadmin changes the sign-up bonus and sees the saved value after reload', async ({
  authenticatedPage: page,
}) => {
  let bonus: {
    tokens: number;
    daily_limit: number;
    updated_at: string | null;
    granted_last_24h: number;
    granted_total: number;
    granted_tokens_total: number;
    held: number;
  } = {
    tokens: 500,
    daily_limit: 100,
    updated_at: null,
    granted_last_24h: 7,
    granted_total: 42,
    granted_tokens_total: 21_000,
    held: 0,
  };

  await page.route('**/v1/users/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(superadminProfile),
    }),
  );
  await page.route('**/v1/billing/signup-bonus', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ tokens: bonus.tokens }),
    }),
  );
  await page.route('**/v1/admin/signup-bonus', async (route) => {
    if (route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON() as { tokens?: number; daily_limit?: number };
      bonus = { ...bonus, ...body, updated_at: new Date().toISOString() };
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(bonus),
    });
  });

  await page.goto('/admin');
  await page.getByRole('tab', { name: 'Pricing' }).click();
  const tokens = page.getByRole('spinbutton', { name: 'Tokens per new user' });
  await expect(tokens).toHaveValue('500');
  await tokens.fill('200');
  await page.getByRole('button', { name: 'Save' }).click();
  const dialog = page.getByRole('dialog', { name: 'Change sign-up bonus?' });
  await expect(dialog).toContainText('from 500 to 200 tokens per verified user');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(tokens).toHaveValue('200');

  await page.reload();
  await page.getByRole('tab', { name: 'Pricing' }).click();
  await expect(page.getByRole('spinbutton', { name: 'Tokens per new user' })).toHaveValue('200');
});
