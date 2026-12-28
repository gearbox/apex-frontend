import { expect, test } from '@playwright/test';
import { copy } from '../src/lib/content/en';
import { SECTION_IDS } from '../src/lib/sections';
import { fits, open, show } from './helpers';

const wire = '#start textPath';
const echo = '#open h2';

test('the typed line shows on the wire and in the last section', async ({ page }) => {
  await open(page);
  const input = page.getByLabel(copy.start.lineLabel);
  await input.fill('A moth in the headlight');
  await expect(page.locator(wire)).toContainText('A moth in the headlight');
  await expect(page.locator(echo)).toHaveText('A moth in the headlight');

  // It survives scrolling and resizing.
  await show(page, 'open');
  await page.setViewportSize({ width: 600, height: 800 });
  await show(page, 'start');
  await expect(input).toHaveValue('A moth in the headlight');
  await expect(page.locator(echo)).toHaveText('A moth in the headlight');

  await input.fill('');
  await expect(page.locator(wire)).toContainText(copy.start.emptyLine);
  await expect(page.locator(echo)).toHaveText(copy.start.emptyLine);
});

for (const letter of ['W', 'Ш'])
  test(`70 wide characters (${letter}) cause no sideways scroll at 320 px`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await open(page);
    const input = page.getByLabel(copy.start.lineLabel);
    await input.fill(letter.repeat(80));
    await expect(input).toHaveValue(letter.repeat(70));
    await expect(page.locator(echo)).toHaveText(letter.repeat(70));
    await show(page, 'open');
    await fits(page);
    // The browser would let the page scroll sideways without these two.
    const overflow = await page
      .locator(echo)
      .evaluate((heading) => heading.scrollWidth - heading.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

test('draws the line as the page scrolls, to the very end', async ({ page }) => {
  await open(page);
  const offset = (id: string) =>
    page
      .locator(`#${id} > .line path`)
      .evaluate((path: SVGPathElement) => parseFloat(path.style.strokeDashoffset));

  await expect.poll(() => offset('open')).toBeGreaterThan(0);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  for (const id of SECTION_IDS) await expect.poll(() => offset(id), { message: id }).toBe(0);
});

test('typing doesn’t sample the drawings again', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const input = page.getByLabel(copy.start.lineLabel);
  await input.fill('One');
  const height = () => page.locator(echo).evaluate((heading) => heading.clientHeight);
  const before = await height();
  await page.waitForTimeout(300);

  await page.evaluate(() => {
    const counted = window as unknown as { lookups: number };
    counted.lookups = 0;
    const original = SVGPathElement.prototype.getPointAtLength;
    SVGPathElement.prototype.getPointAtLength = function (distance) {
      counted.lookups++;
      return original.call(this, distance);
    };
  });
  // The heading grows, so the page is measured again.
  await input.fill('The last tram home, and I am the only one on it tonight');
  await expect.poll(height).toBeGreaterThan(before);
  await page.waitForTimeout(300);
  const lookups = await page.evaluate(() => (window as unknown as { lookups: number }).lookups);
  // One per line, for each of the few measurements.
  expect(lookups).toBeLessThan(100);
});

test('reads no layout while it scrolls', async ({ page }) => {
  await open(page);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await show(page, 'song');
  await page.waitForTimeout(300);

  const reads = await page.evaluate(async () => {
    const step = (document.documentElement.scrollHeight - innerHeight) / 30;
    const found: string[] = [];
    const count = (owner: object, name: string) => {
      const descriptor = Object.getOwnPropertyDescriptor(owner, name)!;
      const key = 'value' in descriptor ? 'value' : 'get';
      const original = descriptor[key] as (...args: unknown[]) => unknown;
      Object.defineProperty(owner, name, {
        ...descriptor,
        [key]: function (this: unknown, ...args: unknown[]) {
          found.push(name);
          return original.apply(this, args);
        },
      });
    };
    for (const name of ['getBoundingClientRect', 'getClientRects']) count(Element.prototype, name);
    for (const name of ['clientWidth', 'clientHeight', 'scrollWidth', 'scrollHeight'])
      count(Element.prototype, name);
    for (const name of ['offsetTop', 'offsetLeft', 'offsetWidth', 'offsetHeight'])
      count(HTMLElement.prototype, name);
    count(SVGTextContentElement.prototype, 'getComputedTextLength');
    count(window, 'getComputedStyle');

    const frame = () => new Promise((done) => requestAnimationFrame(done));
    for (let i = 0; i <= 30; i++) {
      window.scrollTo(0, i * step);
      await frame();
      await frame();
    }
    return [...new Set(found)];
  });

  expect(reads).toEqual([]);
});
