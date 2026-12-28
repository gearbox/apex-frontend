import { expect, type Page } from '@playwright/test';
import { copy } from '../src/lib/content/en';
import type { SectionId } from '../src/lib/sections';

/** Load the page and wait until it has mounted: the cats wake up then. */
export async function open(page: Page): Promise<void> {
  await page.goto('/', { waitUntil: 'networkidle' });
  await expect(page.locator('#start .cat')).toBeEnabled();
}

/** Put the middle of a section in the middle of the viewport, which makes it the active one. */
export async function show(page: Page, id: SectionId): Promise<void> {
  await page.evaluate((id) => {
    const { top, height } = document.getElementById(id)!.getBoundingClientRect();
    window.scrollBy(0, top + height / 2 - window.innerHeight / 2);
  }, id);
}

export const bar = (page: Page) => page.locator('[data-bar]');

/** The play button on the bar. The song section has another one. */
export const playButton = (page: Page) =>
  bar(page).getByRole('button', {
    name: new RegExp(`${copy.play.idle}|${copy.play.loading}|${copy.play.playing}`),
  });

/** No sideways scroll. */
export async function fits(page: Page): Promise<void> {
  const [scroll, viewport] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(scroll).toBeLessThanOrEqual(viewport!);
}

/** Record what the page asks of Web Audio. */
export async function recordAudio(page: Page): Promise<() => Promise<number[]>> {
  await page.addInitScript(() => {
    const log: number[] = ((window as unknown as { mix: number[] }).mix = []);
    const original = AudioParam.prototype.setTargetAtTime;
    AudioParam.prototype.setTargetAtTime = function (value, time, constant) {
      log.push(value);
      return original.call(this, value, time, constant);
    };
  });
  return () => page.evaluate(() => (window as unknown as { mix: number[] }).mix);
}
