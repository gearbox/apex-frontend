import { expect, test, type Page } from '@playwright/test';
import { copy } from '../src/lib/content/en';
import { bar, open, show } from './helpers';

/** How many animation frames the page asks for in half a second. */
const framesAsked = (page: Page) =>
  page.evaluate(async () => {
    const request = window.requestAnimationFrame;
    let asked = 0;
    window.requestAnimationFrame = (callback) => {
      asked++;
      return request.call(window, callback);
    };
    await new Promise((done) => setTimeout(done, 500));
    window.requestAnimationFrame = request;
    return asked;
  });

test('with reduced motion nothing moves, and everything is there', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await expect.poll(() => framesAsked(page)).toBe(0);

  // Every line is drawn in full, without its lamp.
  const lines = await page
    .locator('.line path')
    .evaluateAll((paths: SVGPathElement[]) =>
      paths.map((path) => [!!path.getAttribute('d'), parseFloat(path.style.strokeDashoffset)]),
    );
  expect(lines).toEqual(Array(11).fill([true, 0]));
  expect(
    await page
      .locator('.line circle')
      .evaluateAll((lamps) => lamps.map((lamp) => lamp.getAttribute('r'))),
  ).toEqual(Array(11).fill('0'));

  await expect(page.locator('#song .word:not(.on)')).toHaveCount(0);
  await expect(page.locator('#film .shot:not(.on)')).toHaveCount(0);

  // The trams stand at their stops and the wire is still.
  await expect(page.locator('#open .arriving')).toHaveAttribute('style', /translateX\(0px\)/);
  await expect(page.locator('#start .scene g[transform]')).toHaveAttribute(
    'transform',
    'translate(0 0)',
  );
  const wire = await page.locator('#wire').getAttribute('d');
  await page.waitForTimeout(300);
  expect(await page.locator('#wire').getAttribute('d')).toBe(wire);
});

test('with reduced motion the bar still follows the scroll', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  await show(page, 'film');
  await expect(bar(page).locator('a[aria-current="true"]')).toHaveText(copy.bar.film);
});

test('the loop starts again when motion is allowed', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(() => framesAsked(page)).toBeGreaterThan(5);
});
