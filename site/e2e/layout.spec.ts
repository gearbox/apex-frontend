import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { copy } from '../src/lib/content/en';
import { SECTION_IDS } from '../src/lib/sections';
import { bar, fits, open, show } from './helpers';

/** With every cat found the counter is on the bar, which is then as full as it gets. */
async function findCats(page: Page): Promise<void> {
  for (const cat of await page.locator('button.cat').all()) await cat.dispatchEvent('click');
}

/** The parts of the bar that must not sit on each other, and the labels that don't fit. */
const crowding = (page: Page) =>
  bar(page).evaluate((element) => {
    const shown = [...element.querySelectorAll<HTMLElement>('button, a, .now, .cats')].filter(
      (part) => part.getClientRects().length,
    );
    const boxes = shown.map((part) => ({
      part,
      box: part.getBoundingClientRect(),
    }));
    const overlaps = boxes.flatMap(({ part, box }, i) =>
      boxes
        .slice(i + 1)
        .filter(
          (other) =>
            box.left < other.box.right - 0.5 &&
            other.box.left < box.right - 0.5 &&
            box.top < other.box.bottom - 0.5 &&
            other.box.top < box.bottom - 0.5,
        )
        .map((other) => `${part.textContent} / ${other.part.textContent}`),
    );
    const clipped = shown
      .filter((part) => part.scrollWidth > part.clientWidth)
      .map((part) => part.textContent);
    return [...overlaps, ...clipped];
  });

for (const width of [320, 390, 768, 900, 1024, 1280, 1920])
  test(`fits ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await open(page);
    await findCats(page);
    for (const id of SECTION_IDS) {
      await show(page, id);
      await fits(page);
      expect(await crowding(page), id).toEqual([]);
    }
  });

for (const width of [390, 1280])
  test(`has no serious accessibility violation at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await open(page);
    await findCats(page);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(
      violations
        .filter(({ impact }) => impact === 'serious' || impact === 'critical')
        .map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target).join(' ')}`),
    ).toEqual([]);
  });

test('keeps clear of the notch in landscape', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Only Chromium can pretend to have a notch.');
  await page.setViewportSize({ width: 852, height: 393 });
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('Emulation.setSafeAreaInsetsOverride', {
    insets: { left: 59, right: 59, bottom: 21 },
  });
  await open(page);
  const outside = await page.evaluate(() =>
    [...document.querySelectorAll('h1, h2, h3, p, dt, dd, a, button:not(.cat), input')]
      .filter((element) => {
        const { left, right, width } = element.getBoundingClientRect();
        return width > 0 && (left < 58.5 || right > innerWidth - 58.5);
      })
      .map((element) => element.textContent?.trim() || element.id),
  );
  expect(outside).toEqual([]);
  await fits(page);
});

test('shows the logo at its full size on the narrowest phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await open(page);
  const logo = page.getByRole('link', { name: copy.brand, exact: true }).getByRole('img');
  await expect
    .poll(() => logo.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  // The header squeezes it when the links next to it need the room.
  expect((await logo.boundingBox())!.width).toBe(Number(await logo.getAttribute('width')));
});

test('has one h1, and everything to press is at least 44 px high', async ({ page }) => {
  await open(page);
  await expect(page.locator('h1')).toHaveCount(1);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('a, button:not(.cat), input')]
      .filter((element) => element.getClientRects().length && element.offsetHeight < 44)
      .map((element) => element.textContent || element.id),
  );
  expect(small).toEqual([]);
});
