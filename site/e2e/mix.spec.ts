import { expect, test, type Page } from '@playwright/test';
import { copy } from '../src/lib/content/en';
import { REQUEST_IDS } from '../src/lib/mix/arrangement';
import { bar, open, playButton, recordAudio, show } from './helpers';

const { requests, cat, reset, replies, tracks, partNames } = copy.mix;

const request = (page: Page, ask: string) =>
  page.locator('#mix').getByRole('button', { name: ask });
const reply = (page: Page) => page.locator('#mix [aria-live]');
const block = (page: Page, track: keyof typeof tracks, part: keyof typeof partNames) =>
  page.getByRole('button', { name: copy.mix.block(tracks[track], partNames[part]), exact: true });

/** What the 25 blocks show. */
const drawing = (page: Page) =>
  page
    .locator('#mix .grid button')
    .evaluateAll((blocks: HTMLElement[]) => blocks.map((element) => element.style.background));

/** Click several requests or blocks in one go, and report which are pressed right after. */
const clickAtOnce = (page: Page, names: string[]) =>
  page.evaluate(async (names) => {
    const buttons = names.map((name) =>
      [...document.querySelectorAll<HTMLButtonElement>('#mix button')].find(
        (button) => (button.ariaLabel ?? button.textContent?.trim()) === name,
      )!,
    );
    for (const button of buttons) button.click();
    await new Promise((done) => setTimeout(done, 0));
    return buttons.map((button) => button.getAttribute('aria-pressed'));
  }, names);

async function openMix(page: Page): Promise<void> {
  await open(page);
  await show(page, 'mix');
}

test('every request changes the mix, and a second tap restores it', async ({ page }) => {
  const recorded = await recordAudio(page);
  await openMix(page);
  const before = await drawing(page);

  for (const id of REQUEST_IDS) {
    const button = request(page, requests[id].ask);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(reply(page)).toHaveText(requests[id].reply);
    // An old tape changes the sound, not the blocks: a low-pass at 1700 Hz.
    if (id === 'oldTape') await expect.poll(recorded).toContain(1700);
    else expect(await drawing(page), id).not.toEqual(before);

    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect(reply(page)).toHaveText(replies.undone);
    await expect.poll(() => drawing(page), { message: id }).toEqual(before);
  }
  // The last filter setting is the open one again.
  expect((await recorded()).slice(-2)).toEqual([16_000, 20]);
});

test('a request starts the music', async ({ page }) => {
  await openMix(page);
  await request(page, requests.dropDrums.ask).click();
  await expect(playButton(page)).toHaveText(copy.play.playing);
});

test('a block switches by hand and starts the music', async ({ page }) => {
  await openMix(page);
  const drums = block(page, 'drums', 'chorus');
  await drums.click();
  await expect(drums).toHaveAttribute('aria-pressed', 'false');
  await expect(reply(page)).toHaveText(replies.block(tracks.drums, false, partNames.chorus));
  await expect(playButton(page)).toHaveText(copy.play.playing);
});

test('a second request lands the first at once', async ({ page }) => {
  await openMix(page);
  const [first, second] = [requests.dropDrums.ask, requests.moreBass.ask];
  expect(await clickAtOnce(page, [first, second])).toEqual(['true', 'false']);
  await expect(request(page, second)).toHaveAttribute('aria-pressed', 'true');
});

test('a block set by hand wins over a request that is still flying', async ({ page }) => {
  await openMix(page);
  const [ask, name] = [requests.moreBass.ask, copy.mix.block(tracks.bass, partNames.chorus)];
  expect(await clickAtOnce(page, [ask, name])).toEqual(['true', 'false']);

  // And it stays so, once the flight would have landed.
  await page.waitForTimeout(1200);
  await expect(request(page, ask)).toHaveAttribute('aria-pressed', 'true');
  await expect(block(page, 'bass', 'chorus')).toHaveAttribute('aria-pressed', 'false');
  await expect(block(page, 'bass', 'verse')).toHaveAttribute('aria-pressed', 'true');
  await expect(reply(page)).toHaveText(replies.block(tracks.bass, false, partNames.chorus));
});

for (const [name, instead, said] of [
  ['"Start over"', reset.ask, reset.reply],
  ['the cat’s mix', cat.ask, cat.reply],
] as const)
  test(`${name} drops a request that is still flying`, async ({ page }) => {
    await openMix(page);
    await clickAtOnce(page, [requests.dropDrums.ask, instead]);
    await page.waitForTimeout(1200);
    await expect(request(page, requests.dropDrums.ask)).toHaveAttribute('aria-pressed', 'false');
    await expect(reply(page)).toHaveText(said);
  });

test('under reduced motion there is no flight', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openMix(page);
  expect(await clickAtOnce(page, [requests.dropDrums.ask])).toEqual(['true']);
});

test('the drawing changes even if the browser refuses audio', async ({ page }) => {
  await page.addInitScript(() => Object.assign(window, { AudioContext: undefined }));
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await openMix(page);
  const before = await drawing(page);
  await request(page, requests.dropDrums.ask).click();
  await expect(request(page, requests.dropDrums.ask)).toHaveAttribute('aria-pressed', 'true');
  expect(await drawing(page)).not.toEqual(before);
  await expect(playButton(page)).toHaveText(copy.play.idle);
  expect(errors).toEqual([]);
});

test('keeps the visitor’s mix while they look around', async ({ page }) => {
  await openMix(page);
  await request(page, requests.voiceAlone.ask).click();
  await block(page, 'keys', 'intro').click();
  await expect(request(page, requests.voiceAlone.ask)).toHaveAttribute('aria-pressed', 'true');
  const mine = await drawing(page);

  await show(page, 'start');
  await page.setViewportSize({ width: 390, height: 844 });
  await show(page, 'mix');
  expect(await drawing(page)).toEqual(mine);
  await expect(request(page, requests.voiceAlone.ask)).toHaveAttribute('aria-pressed', 'true');
});

test('at 390 px the list and the box are on screen together after a tap', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  // Arrive with the list low on the screen, so that the box is under the bar.
  await page.evaluate(() => {
    const list = document.querySelector('#mix .list')!.getBoundingClientRect();
    window.scrollBy(0, list.top - window.innerHeight * 0.6);
  });
  await request(page, requests.dropDrums.ask).click();

  const together = () =>
    page.evaluate(() => {
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      const list = box('#mix .list');
      return list.top >= 0 && box('#mix .box').bottom <= box('[data-bar]').top;
    });
  await expect.poll(together).toBe(true);
});

for (const width of [360, 390, 1280])
  test(`no reply moves the box at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openMix(page);
    const place = () =>
      page.locator('#mix .box').evaluate((box: HTMLElement) => [box.offsetTop, box.offsetHeight]);
    const before = await place();

    const asks = [...REQUEST_IDS.map((id) => requests[id].ask), cat.ask, reset.ask];
    for (const ask of [...asks, ...asks]) {
      await request(page, ask).click();
      expect(await place(), ask).toEqual(before);
    }
    // The longest block reply.
    await block(page, 'strings', 'last').click();
    await block(page, 'strings', 'last').click();
    expect(await place()).toEqual(before);
    await expect(bar(page)).toBeVisible();
  });
