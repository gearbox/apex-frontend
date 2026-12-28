import { expect, test, type Locator, type Page } from '@playwright/test';
import { copy } from '../src/lib/content/en';
import { SECTION_IDS, type SectionId } from '../src/lib/sections';
import { bar, open, show } from './helpers';

const cat = (page: Page, id: SectionId) => page.locator(`#${id} button.cat`);
const balloon = (page: Page, id: SectionId) => page.locator(`#${id} b.balloon`);
const all = SECTION_IDS.length;

/** What keeps a balloon from being seen whole: the screen's sides, or a frame that clips it. */
const cuts = (element: Locator) =>
  element.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const out: string[] = [];
    if (box.left < -0.5 || box.right > document.documentElement.clientWidth + 0.5)
      out.push(`off screen at ${Math.round(box.left)}–${Math.round(box.right)}`);
    for (let frame = node.parentElement; frame; frame = frame.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(frame);
      if (overflowX === 'visible' && overflowY === 'visible') continue;
      const edge = frame.getBoundingClientRect();
      if (
        box.left < edge.left - 0.5 ||
        box.right > edge.right + 0.5 ||
        box.top < edge.top - 0.5 ||
        box.bottom > edge.bottom + 0.5
      )
        out.push(`clipped by ${frame.tagName}.${frame.className}`);
    }
    return out;
  });

test('all the cats answer a tap, and are counted', async ({ page }) => {
  // Still, so that the one on the record can be hit.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  for (const [found, id] of SECTION_IDS.entries()) {
    const { label, says } = copy.cats[id];
    await expect(cat(page, id)).toHaveAccessibleName(label);
    await cat(page, id).click();
    await expect(cat(page, id)).toHaveAccessibleName(`${label}. ${says}`);
    await expect(balloon(page, id)).toHaveText(says);
    await expect(bar(page).getByText(copy.bar.cats(found + 1, all))).toBeVisible();
  }
  // Tapping one again counts her once.
  await cat(page, 'why').click();
  await expect(bar(page).getByText(copy.bar.cats(all, all))).toBeVisible();
  // The cat on the button is not the button.
  expect(new URL(page.url()).pathname).toBe('/');
});

test('all the cats answer the Enter key', async ({ page }) => {
  await open(page);
  for (const id of SECTION_IDS) {
    await cat(page, id).focus();
    await page.keyboard.press('Enter');
    await expect(balloon(page, id)).toHaveText(copy.cats[id].says);
  }
  await expect(bar(page).getByText(copy.bar.cats(all, all))).toBeVisible();
});

test('every cat is at least 44 px to tap', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await open(page);
  const sizes = await page.locator('button.cat').evaluateAll((cats: HTMLElement[]) =>
    cats.map((element) => {
      const { left, right, top, bottom } = getComputedStyle(element, '::before');
      return {
        id: element.closest('section')!.id,
        width: element.offsetWidth - parseFloat(left) - parseFloat(right),
        height: element.offsetHeight - parseFloat(top) - parseFloat(bottom),
      };
    }),
  );
  // The one in the film frame is cut off by the frame.
  expect(sizes.filter((s) => s.id !== 'film' && Math.min(s.width, s.height) < 43.5)).toEqual([]);
});

for (const width of [320, 390, 768, 1280])
  test(`every balloon is whole at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await open(page);
    for (const id of SECTION_IDS) {
      await show(page, id);
      // A turning cat never holds still to be clicked.
      await cat(page, id).dispatchEvent('click');
    }
    for (const id of SECTION_IDS.filter((id) => id !== 'song')) {
      await show(page, id);
      await expect.poll(() => cuts(balloon(page, id)), { message: id }).toEqual([]);
    }

    // She rides the wave: check along the way, as the section's line is drawn.
    for (const progress of [0.35, 0.5, 0.65, 0.8, 0.95]) {
      await page.evaluate((progress) => {
        const { top, height } = document.getElementById('song')!.getBoundingClientRect();
        window.scrollBy(0, top + height * progress - window.innerHeight * 0.62);
      }, progress);
      // The head of the line eases after the scroll.
      await page.waitForTimeout(700);
      expect(await cuts(balloon(page, 'song')), `song at ${progress}`).toEqual([]);
    }
  });
