import { expect, test } from '@playwright/test';
import { copy } from '../src/lib/content/en';
import { open, show } from './helpers';
import { SECTION_IDS } from '../src/lib/sections';

test('is readable without JavaScript', async ({ browser }) => {
  const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
  await page.goto('/');
  await expect(page.locator('h1')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Open the studio' }).first()).toHaveAttribute(
    'href',
    'https://studio.synthara.app/register',
  );

  for (const heading of [
    copy.start.title,
    copy.why.title,
    copy.artist.title,
    copy.lyrics.title,
    copy.song.title,
    copy.film.title,
    copy.release.title,
    copy.anywhere.title,
    copy.notes.title,
    copy.mix.title,
    copy.start.line,
  ])
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();

  for (const { question, answer } of copy.notes.items) {
    await expect(page.getByText(question, { exact: true })).toBeVisible();
    await expect(page.getByText(answer, { exact: true })).toBeVisible();
  }

  // What only JavaScript can do is absent or asleep, and nothing waits dimmed for it.
  await expect(page.getByRole('button', { name: copy.play.idle })).toHaveCount(0);
  await expect(page.locator('button.cat:disabled')).toHaveCount(SECTION_IDS.length);
  await expect(page.locator('#song .word:not(.on)')).toHaveCount(0);
  await expect(page.locator('#film .shot:not(.on)')).toHaveCount(0);
  await expect(page.locator('.line path[d]')).toHaveCount(0);
});

test('loads only its own files and breaks no content rule', async ({ page, baseURL }) => {
  const foreign: string[] = [];
  const errors: string[] = [];
  page.on('request', (request) => {
    if (!request.url().startsWith(`${baseURL}/`) && !request.url().startsWith('data:'))
      foreign.push(request.url());
  });
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(String(error)));
  await open(page);
  for (const id of SECTION_IDS) await show(page, id);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForLoadState('networkidle');
  expect({ foreign, errors }).toEqual({ foreign: [], errors: [] });
});

test('describes itself to whoever links to it', async ({ page, request }) => {
  await page.goto('/');
  const meta = (name: string) =>
    page.locator(`meta[property="${name}"], meta[name="${name}"]`).getAttribute('content');
  expect(await meta('og:title')).toBe(copy.meta.title);
  expect(await meta('twitter:card')).toBe('summary_large_image');
  expect(await meta('og:image')).toBe('https://synthara.app/og.png');
  expect((await request.get('/og.png')).headers()['content-type']).toBe('image/png');

  const fonts = await page.locator('link[rel="preload"][as="font"]').all();
  expect(fonts).toHaveLength(2);
  for (const font of fonts)
    expect((await request.get((await font.getAttribute('href'))!)).ok()).toBe(true);
});
