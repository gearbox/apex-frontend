import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'allow' });

test.describe('deep links under an active service worker', () => {
  test('connect consent and dynamic artist navigations load the app without asset 404s', async ({
    page,
  }) => {
    const asset404s: string[] = [];
    page.on('response', (response) => {
      const pathname = new URL(response.url()).pathname;
      if (pathname.startsWith('/_app/') && response.status() === 404) {
        asset404s.push(pathname);
      }
    });

    await page.goto('/');
    await expect(page).toHaveURL(/\/login/);
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('/service-worker.js', { scope: '/' });
    });
    await page.reload();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller));

    const deepLinks = [
      '/connect/authorize?request=e2e',
      '/app/artists/11111111-1111-4111-8111-111111111111',
    ];

    for (const deepLink of deepLinks) {
      await page.goto(deepLink);
      await expect(page.getByLabel('Email')).toBeVisible();
      await expect(page).toHaveURL(/\/login\?/);
      expect(new URL(page.url()).searchParams.get('redirect')).toBe(deepLink);
    }

    expect(asset404s).toEqual([]);
  });
});
