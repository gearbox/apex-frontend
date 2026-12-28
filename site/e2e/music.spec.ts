import { expect, test } from '@playwright/test';
import { copy } from '../src/lib/content/en';
import { SECTION_IDS } from '../src/lib/sections';
import { open, playButton, recordAudio, show } from './helpers';

/** One arrangement sets every instrument, then the two filters. */
const ARRANGEMENT = 11;

test('scrolling while playing changes the music in every section', async ({ page }) => {
  const recorded = await recordAudio(page);
  await open(page);
  await playButton(page).click();
  await expect(playButton(page)).toHaveText(copy.play.playing);

  let previous = (await recorded()).slice(-ARRANGEMENT);
  expect(previous).toHaveLength(ARRANGEMENT);

  for (const id of SECTION_IDS.slice(1)) {
    const before = (await recorded()).length;
    await show(page, id);
    await expect
      .poll(async () => (await recorded()).length, { message: id })
      .toBeGreaterThan(before);
    const now = (await recorded()).slice(-ARRANGEMENT);
    expect(now, id).not.toEqual(previous);
    previous = now;
  }

  await playButton(page).click();
  await expect(playButton(page)).toHaveText(copy.play.idle);
});

test('plays from the button in the song section too', async ({ page }) => {
  await open(page);
  await show(page, 'song');
  await page.locator('#song').getByRole('button', { name: copy.play.idle }).click();
  await expect(playButton(page)).toHaveText(copy.play.playing);
  await page.locator('#song').getByRole('button', { name: copy.play.playing }).click();
  await expect(playButton(page)).toHaveText(copy.play.idle);
});
