import { type Page } from '@playwright/test';
import { test, expect } from '../fixtures/auth.fixture';
import { jsonRoute } from '../helpers/api';
import { expectNoSeriousAxeViolations } from '../helpers/accessibility';
import { createStudioTrack, stubStudio } from './studio-fixture';

const now = new Date().toISOString();
const plan = {
  id: 'plan-editing',
  track_id: 't1',
  version_number: 1,
  parent_version_id: null,
  origin: 'user',
  schema_version: 3,
  content_hash: 'plan-editing-hash',
  created_at: now,
  is_current: true,
  kind: 'plan',
  content: {
    title: 'Timeline editing',
    instrumental: false,
    references: [],
    sections: [
      { id: 'verse-a', kind: 'verse', label: 'Verse', delivery: [], instrumental: false },
      { id: 'chorus-a', kind: 'chorus', label: 'Chorus', delivery: [], instrumental: false },
    ],
  },
};
const lyrics = {
  id: 'lyrics-editing',
  track_id: 't1',
  version_number: 1,
  parent_version_id: null,
  based_on_plan_version_id: plan.id,
  origin: 'user',
  schema_version: 1,
  content_hash: 'lyrics-editing-hash',
  created_at: now,
  is_current: true,
  kind: 'lyrics',
  content: {
    language: 'en',
    sections: [
      { section_id: 'verse-a', lines: [{ text: 'Verse line', delivery: [] }] },
      { section_id: 'chorus-a', lines: [{ text: 'Chorus line', delivery: [] }] },
    ],
  },
};

interface EditingApiOptions {
  initialTimeline?: boolean;
}

async function installEditingApi(page: Page, { initialTimeline = true }: EditingApiOptions = {}) {
  const timeline = {
    id: 'timeline-suno-editing',
    audio_version_id: 'audio-editing',
    track_id: 't1',
    version_number: 1,
    parent_id: null as string | null,
    origin: 'aligner',
    is_complete: false,
    is_current: false,
    created_at: now,
    content: {
      sections: [{ section_id: 'verse-a', start_ms: 0, end_ms: 5000 }],
      lines: [{ section_id: 'verse-a', line_index: 0, start_ms: 1000, end_ms: 3000, words: [] }],
    },
  };
  let timelineCount = initialTimeline ? 1 : 0;
  let currentTimelineId: string | null = null;
  let createdBody: Record<string, unknown> | undefined;
  const audio = {
    id: 'audio-editing',
    track_id: 't1',
    version_number: 2,
    label: null,
    origin: 'suno',
    external: { provider: 'suno', ref: 'suno-song-editing' },
    asset: {
      media_type: 'audio',
      original: {
        url: '/v1/content/uploads/timeline-editing-audio',
        width: null,
        height: null,
        content_type: 'audio/wav',
        size_bytes: 160_044,
        duration_ms: 10_000,
      },
      variants: [],
      asset_ref: 'upload:timeline-editing-audio',
    },
    duration_ms: 10_000,
    plan_version_id: plan.id,
    lyrics_version_id: lyrics.id,
    is_current: true,
    current_timeline_id: null as string | null,
    timeline_count: timelineCount,
    timeline_complete: null as boolean | null,
    storyboard_count: 0,
    created_at: now,
    updated_at: now,
  };
  const summary = () => ({
    id: timeline.id,
    audio_version_id: timeline.audio_version_id,
    track_id: timeline.track_id,
    version_number: timeline.version_number,
    parent_id: timeline.parent_id,
    origin: timeline.origin,
    is_complete: timeline.is_complete,
    is_current: currentTimelineId === timeline.id,
    created_at: timeline.created_at,
  });

  await page.route('**/v1/studio/tracks/t1/audio**', (route) => {
    if (route.request().method() === 'GET') {
      return jsonRoute({ items: [audio], limit: 30, has_more: false, next_cursor: null })(route);
    }
    return route.fallback();
  });
  await page.route('**/v1/studio/audio/audio-editing**', async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (route.request().method() === 'GET' && pathname.endsWith('/timelines')) {
      return jsonRoute({
        items: timelineCount > 0 ? [summary()] : [],
        limit: 50,
        has_more: false,
        next_cursor: null,
      })(route);
    }
    if (route.request().method() === 'POST' && pathname.endsWith('/timelines')) {
      createdBody = route.request().postDataJSON() as Record<string, unknown>;
      timelineCount += 1;
      const body = createdBody as {
        parent_id: string | null;
        make_current: boolean;
        content: typeof timeline.content;
      };
      timeline.id = 'timeline-created-editing';
      timeline.version_number = 2;
      timeline.parent_id = body.parent_id;
      timeline.origin = 'user';
      timeline.is_complete = body.content.sections.length === 2 && body.content.lines.length === 2;
      timeline.content = body.content;
      currentTimelineId = body.make_current ? timeline.id : null;
      audio.current_timeline_id = currentTimelineId;
      audio.timeline_count = timelineCount;
      audio.timeline_complete = currentTimelineId ? timeline.is_complete : null;
      return jsonRoute({ ...timeline, is_current: currentTimelineId === timeline.id }, 201)(route);
    }
    if (pathname === '/v1/studio/audio/audio-editing') return jsonRoute(audio)(route);
    return route.fallback();
  });
  await page.route('**/v1/studio/timelines/timeline-suno-editing', (route) =>
    jsonRoute(timeline)(route),
  );
  await page.route('**/v1/studio/versions/*', (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1);
    return jsonRoute(id === plan.id ? plan : lyrics)(route);
  });
  await page.route('**/v1/library/assets/*/peaks**', (route) =>
    jsonRoute({ version: 1, buckets: 1024, level: 'overview', peaks: Array(2048).fill(0) })(route),
  );
  await page.route('**/v1/content/uploads/timeline-editing-audio', (route) =>
    route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'audio/wav', 'Accept-Ranges': 'bytes' },
      body: wavFixture(),
    }),
  );
  return { createdBody: () => createdBody };
}

function wavFixture(): Buffer {
  const sampleRate = 8000;
  const seconds = 10;
  const dataSize = sampleRate * seconds * 2;
  const wav = Buffer.alloc(44 + dataSize);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + dataSize, 4);
  wav.write('WAVE', 8);
  wav.write('fmt ', 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(dataSize, 40);
  return wav;
}

test('@cross-browser edits and taps a Suno draft, then saves a complete child version', async ({
  authenticatedPage: page,
}) => {
  await stubStudio(page, true, true);
  const api = await installEditingApi(page);
  await createStudioTrack(page, { projectName: 'Timeline edit', trackTitle: 'Timeline track' });
  await page.goto('/projects/p1/tracks/t1/audio/audio-editing/timeline');

  await page.getByRole('button', { name: 'Edit timing' }).click();
  await expect(page.getByRole('heading', { name: 'Editing v1' })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await page.getByRole('button', { name: 'Fill gaps' }).click();
  await page.getByRole('button', { name: 'Edit times: Chorus' }).click();
  await page.getByRole('button', { name: 'Start: 10 ms' }).click();
  await page.getByRole('button', { name: 'Tap along' }).click();
  const tap = page.getByRole('button', { name: 'Next line' });
  await expect(tap).toBeFocused();
  await page.getByRole('button', { name: 'Pause audio' }).click();
  await tap.focus();
  await expect(page.locator('p').filter({ hasText: 'Chorus line' })).toBeVisible();
  await expectNoSeriousAxeViolations(page);
  await tap.press('ArrowRight');
  await page.keyboard.press('t');
  await expect(page.getByText('Every line in this section is timed.')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page).toHaveURL(/\?version=timeline-created-editing$/);
  expect(api.createdBody()).toMatchObject({
    parent_id: 'timeline-suno-editing',
    make_current: true,
  });
  await expect(page.getByText('Sections timed: 2 / 2')).toBeVisible();
  await expect(page.getByText('Lines timed: 2 / 2')).toBeVisible();
});

test('@cross-browser creates a timeline from the audio menu without a parent', async ({
  authenticatedPage: page,
}) => {
  await stubStudio(page, true, true);
  const api = await installEditingApi(page, { initialTimeline: false });
  await createStudioTrack(page, { projectName: 'Timeline create', trackTitle: 'Timeline track' });
  await page.locator('#track-audio-row-audio-editing [data-audio-menu]').click();
  await page.getByRole('menuitem', { name: 'Timeline' }).click();
  await page.getByRole('button', { name: 'Create timeline' }).click();
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page).toHaveURL(/\?version=timeline-created-editing$/);
  expect(api.createdBody()).toMatchObject({ parent_id: null, make_current: true });
});

test('@cross-browser drags a boundary in one Undo step and keeps the draft over a reload', async ({
  authenticatedPage: page,
}) => {
  await stubStudio(page, true, true);
  await installEditingApi(page);
  await createStudioTrack(page, { projectName: 'Timeline drag', trackTitle: 'Timeline track' });
  await page.goto('/projects/p1/tracks/t1/audio/audio-editing/timeline');
  await page.getByRole('button', { name: 'Edit timing' }).click();
  const end = page.getByLabel('End', { exact: true });
  await expect(end).toHaveValue('0:05.000');

  const handle = page.locator('[data-boundary-handle="end"]');
  const box = (await handle.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 30, y, { steps: 5 });
  await page.mouse.move(x + 60, y, { steps: 5 });
  await page.mouse.up();
  await expect(end).not.toHaveValue('0:05.000');
  const dragged = await end.inputValue();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(end).toHaveValue('0:05.000');
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();

  await page.getByRole('button', { name: 'End: 100 ms' }).click();
  await expect(end).toHaveValue('0:05.100');
  expect(dragged).not.toBe('0:05.100');
  await page.reload();
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(end).toHaveValue('0:05.100');
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Discard' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Edit timing' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Resume' })).toHaveCount(0);
});

test('@cross-browser asks before closing when the device refuses the last edit', async ({
  authenticatedPage: page,
}) => {
  await stubStudio(page, true, true);
  await installEditingApi(page);
  await createStudioTrack(page, { projectName: 'Timeline quota', trackTitle: 'Timeline track' });
  await page.goto('/projects/p1/tracks/t1/audio/audio-editing/timeline');
  await page.getByRole('button', { name: 'Edit timing' }).click();
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.includes('timeline-draft')) throw new DOMException('Full', 'QuotaExceededError');
      setItem.call(this, key, value);
    };
  });
  // One task: the autosave's pause can't end between the edit and Close.
  await page.evaluate(() => {
    const press = (name: string) =>
      [...document.querySelectorAll('button')]
        .find((button) => (button.ariaLabel ?? button.textContent)?.trim() === name)!
        .click();
    press('End: 100 ms');
    press('Close');
  });
  const sheet = page.getByRole('dialog', { name: 'Leave without saving?' });
  await sheet.getByRole('button', { name: 'Stay' }).click();
  await expect(page.getByLabel('End', { exact: true })).toHaveValue('0:05.100');
  await expect(page.getByText('Draft autosave is unavailable.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await sheet.getByRole('button', { name: 'Leave' }).click();
  await expect(page.getByRole('button', { name: 'Edit timing' })).toBeVisible();
});

test('@cross-browser a save during a drag leaves the handles working', async ({
  authenticatedPage: page,
  isMobile,
}) => {
  test.skip(isMobile, 'Needs a mouse and a keyboard at once.');
  await stubStudio(page, true, true);
  await installEditingApi(page);
  await createStudioTrack(page, {
    projectName: 'Timeline drag save',
    trackTitle: 'Timeline track',
  });
  await page.goto('/projects/p1/tracks/t1/audio/audio-editing/timeline');
  const end = page.getByLabel('End', { exact: true });
  const handle = page.locator('[data-boundary-handle="end"]');
  const edit = page.getByRole('button', { name: 'Edit timing' });
  async function pull(by: number) {
    const box = (await handle.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + by, y, { steps: 5 });
  }

  await edit.click();
  await pull(60);
  await expect(end).not.toHaveValue('0:05.000');
  await page.keyboard.press('Control+s');
  await expect(edit).toBeVisible();
  await page.mouse.up();

  await edit.click();
  const saved = await end.inputValue();
  await pull(40);
  await page.mouse.up();
  await expect(end).not.toHaveValue(saved);
});
