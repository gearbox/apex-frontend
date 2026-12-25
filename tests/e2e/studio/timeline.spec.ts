import { type Page } from '@playwright/test';
import { test, expect } from '../fixtures/auth.fixture';
import { jsonRoute } from '../helpers/api';
import { expectNoSeriousAxeViolations } from '../helpers/accessibility';
import { createStudioTrack, stubStudio } from './studio-fixture';

const now = new Date().toISOString();
const plan = {
  id: 'plan-timeline',
  track_id: 't1',
  version_number: 1,
  parent_version_id: null,
  origin: 'user',
  schema_version: 3,
  content_hash: 'plan-timeline-hash',
  created_at: now,
  is_current: true,
  kind: 'plan',
  content: {
    title: 'Timeline track',
    instrumental: false,
    references: [],
    sections: [{ id: 'verse-a', kind: 'verse', label: 'Verse', delivery: [], instrumental: false }],
  },
};
const lyrics = {
  id: 'lyrics-timeline',
  track_id: 't1',
  version_number: 1,
  parent_version_id: null,
  based_on_plan_version_id: 'plan-timeline',
  origin: 'user',
  schema_version: 1,
  content_hash: 'lyrics-timeline-hash',
  created_at: now,
  is_current: true,
  kind: 'lyrics',
  content: {
    language: 'en',
    sections: [
      {
        section_id: 'verse-a',
        lines: [
          { text: 'First line', delivery: [] },
          { text: 'Second line', delivery: [] },
        ],
      },
    ],
  },
};

function wavFixture(seconds = 10): Buffer {
  const sampleRate = 8000;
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

async function installTimelineApi(page: Page) {
  const timeline = {
    id: 'timeline-suno-1',
    audio_version_id: 'audio-timeline',
    track_id: 't1',
    version_number: 1,
    parent_id: null,
    origin: 'aligner',
    is_complete: false,
    is_current: false,
    created_at: now,
    content: {
      sections: [{ section_id: 'verse-a', start_ms: 0, end_ms: 10_000 }],
      lines: [{ section_id: 'verse-a', line_index: 0, start_ms: 0, end_ms: 500, words: [] }],
    },
  };
  let timelineCurrentId: string | null = null;
  let timelineCount = 1;
  const audio = {
    id: 'audio-timeline',
    track_id: 't1',
    version_number: 2,
    label: null,
    origin: 'suno',
    external: { provider: 'suno', ref: 'suno-song-timeline' },
    asset: {
      media_type: 'audio',
      original: {
        url: '/v1/content/uploads/timeline-audio',
        width: null,
        height: null,
        content_type: 'audio/wav',
        size_bytes: 160_044,
        duration_ms: 10_000,
      },
      variants: [],
      asset_ref: 'upload:timeline-audio',
    },
    duration_ms: 10_000,
    plan_version_id: plan.id,
    lyrics_version_id: lyrics.id,
    is_current: false,
    current_timeline_id: null as string | null,
    timeline_count: timelineCount,
    timeline_complete: null as boolean | null,
    storyboard_count: 0,
    created_at: now,
    updated_at: now,
  };
  await page.route('**/v1/studio/tracks/t1/audio**', (route) => {
    if (route.request().method() === 'GET') {
      return jsonRoute({ items: [audio], limit: 30, has_more: false, next_cursor: null })(route);
    }
    return route.fallback();
  });
  await page.route('**/v1/studio/audio/audio-timeline**', async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (route.request().method() === 'GET' && pathname.endsWith('/timelines')) {
      const summary = {
        id: timeline.id,
        audio_version_id: timeline.audio_version_id,
        track_id: timeline.track_id,
        version_number: timeline.version_number,
        parent_id: timeline.parent_id,
        origin: timeline.origin,
        is_complete: timeline.is_complete,
        is_current: timeline.is_current,
        created_at: timeline.created_at,
      };
      return jsonRoute({
        items:
          timelineCount > 0 ? [{ ...summary, is_current: timelineCurrentId === timeline.id }] : [],
        limit: 50,
        has_more: false,
        next_cursor: null,
      })(route);
    }
    if (route.request().method() === 'PUT' && pathname.endsWith('/current-timeline')) {
      const body = route.request().postDataJSON() as { timeline_id: string | null };
      timelineCurrentId = body.timeline_id;
      audio.current_timeline_id = timelineCurrentId;
      audio.timeline_complete = timelineCurrentId ? timeline.is_complete : null;
      timeline.is_current = timelineCurrentId === timeline.id;
      return jsonRoute(audio)(route);
    }
    return jsonRoute(audio)(route);
  });
  await page.route('**/v1/studio/timelines/timeline-suno-1', async (route) => {
    if (route.request().method() === 'DELETE') {
      timelineCount = Math.max(0, timelineCount - 1);
      audio.timeline_count = timelineCount;
      return route.fulfill({ status: 204 });
    }
    return jsonRoute(timeline)(route);
  });
  await page.route('**/v1/studio/versions/*', (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1);
    return jsonRoute(id === plan.id ? plan : lyrics)(route);
  });
  const detailRequests: string[] = [];
  const exportRequests: string[] = [];
  await page.route('**/v1/studio/timelines/timeline-suno-1/exports/*', async (route) => {
    exportRequests.push(route.request().url());
    await jsonRoute({
      timeline_id: timeline.id,
      format: 'lrc',
      text: '[00:00.00]First line\n',
      warnings: [{ code: 'untimed_lines', count: 1 }],
    })(route);
  });
  await page.route('**/v1/library/assets/*/peaks**', (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('level') === 'detail') {
      detailRequests.push(url.searchParams.get('from_ms') ?? '');
      return jsonRoute({
        level: 'detail',
        version: 1,
        bucket_ms: 20,
        total_buckets: 500,
        from_bucket: 0,
        peaks: Array.from({ length: 1000 }, (_value, index) => (index % 2 === 0 ? -60 : 60)),
      })(route);
    }
    return jsonRoute({ version: 1, buckets: 1024, level: 'overview', peaks: Array(2048).fill(0) })(
      route,
    );
  });
  await page.route('**/v1/content/uploads/timeline-audio', (route) =>
    route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'audio/wav', 'Accept-Ranges': 'bytes' },
      body: wavFixture(),
    }),
  );
  return { detailRequests, exportRequests };
}

test('@cross-browser reviews a Suno timeline, controls playback, and manages its version', async ({
  authenticatedPage: page,
}, testInfo) => {
  await stubStudio(page, true, true);
  await createStudioTrack(page, { projectName: 'Timeline review', trackTitle: 'Timeline track' });
  const requests = await installTimelineApi(page);

  await page.getByRole('link', { name: 'Review timing' }).click();
  await expect(page).toHaveURL(/\/audio\/audio-timeline\/timeline$/);
  await expect(page.getByText(/This is Suno's timing draft/)).toBeVisible();
  await expect(page.getByText('Sections timed: 1 / 1').first()).toBeVisible();
  await expect(page.getByText('Lines timed: 1 / 2').first()).toBeVisible();
  await expectNoSeriousAxeViolations(page);

  const play = page.getByRole('button', { name: 'Play audio' });
  await play.click();
  await expect(page.getByRole('button', { name: 'Pause audio' })).toBeVisible();
  const firstLine = page.getByRole('button', { name: /First line/ });
  const secondLine = page.getByRole('button', { name: /Second line/ });
  await expect(firstLine).toHaveAttribute('aria-current', 'time');
  await expect(secondLine).toHaveCount(0);
  await page.getByRole('button', { name: 'Pause audio' }).click();
  await firstLine.click();

  await page.getByRole('button', { name: 'Zoom 4×' }).click();
  await expect.poll(() => requests.detailRequests.length).toBeGreaterThan(0);
  expect(requests.detailRequests).toEqual(['0']);

  await page.getByRole('button', { name: 'Zoom 16×' }).click();
  const canvas = page.locator('.timeline-scroll canvas');
  await expect
    .poll(() =>
      canvas.evaluate((element) => {
        const waveform = element as HTMLCanvasElement;
        const context = waveform.getContext('2d');
        if (!context) return 0;
        const pixels = context.getImageData(0, 0, waveform.width, waveform.height).data;
        let painted = 0;
        for (let index = 3; index < pixels.length; index += 4) {
          if (pixels[index] !== 0) painted += 1;
        }
        return painted;
      }),
    )
    .toBeGreaterThan(0);
  const canvasMetrics = await canvas.evaluate((element) => {
    const waveform = element as HTMLCanvasElement;
    const context = waveform.getContext('2d');
    if (!context) return { width: waveform.width, visibleWidth: waveform.clientWidth, painted: 0 };
    const pixels = context.getImageData(0, 0, waveform.width, waveform.height).data;
    let painted = 0;
    for (let index = 3; index < pixels.length; index += 4) {
      if (pixels[index] !== 0) painted += 1;
    }
    return {
      width: waveform.width,
      visibleWidth: waveform.getBoundingClientRect().width,
      painted,
    };
  });
  expect(canvasMetrics.width).toBeLessThanOrEqual(
    canvasMetrics.visibleWidth * (await page.evaluate(() => window.devicePixelRatio)),
  );
  expect(canvasMetrics.painted).toBeGreaterThan(0);

  const follow = page.getByRole('button', { name: 'Follow playhead' });
  await expect(follow).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('ArrowRight');
  await expect
    .poll(() => page.locator('.timeline-scroll').evaluate((element) => element.scrollLeft))
    .toBeGreaterThan(0);
  await expect(follow).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Use as current timeline' }).click();
  await expect(page.getByText(/This is Suno's timing draft/)).toHaveCount(0);
  if (testInfo.project.name.includes('mobile')) {
    await page.getByRole('button', { name: 'Versions: 1' }).click();
  }
  await expect(page.getByText('Current', { exact: true }).first()).toBeVisible();

  await page.getByRole('button', { name: /Actions for v1/ }).click();
  await page.getByRole('menuitem', { name: 'Export LRC' }).click();
  const untimedToast = page.getByText("Lines left out because they aren't timed: 1");
  await expect(untimedToast).toBeVisible();
  if (testInfo.project.name.includes('mobile')) {
    await expect(page.getByRole('dialog', { name: 'Versions: 1' })).toHaveCount(0);
    const toastIsOnTop = await untimedToast.evaluate((element) => {
      const toast = element.closest('[role="alert"]');
      if (!toast) return false;
      const rect = toast.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return hit !== null && toast.contains(hit);
    });
    expect(toastIsOnTop).toBe(true);
    await page.getByRole('button', { name: 'Versions: 1' }).click();
  }

  await page.getByRole('button', { name: /Actions for v1/ }).click();
  await page.getByRole('menuitem', { name: 'Stop using' }).click();
  await expect(page.getByText('Current', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: /Actions for v1/ }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page
    .getByRole('dialog', { name: 'Delete v1?' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(page.getByRole('button', { name: 'Create timeline' })).toBeVisible();
  if (testInfo.project.name.includes('mobile')) {
    await page.getByRole('button', { name: 'Close' }).click();
  }

  await page.getByRole('link', { name: 'Back to track' }).last().click();
  await expect(page).toHaveURL(/\/tracks\/t1$/);
  await expect(page.getByRole('button', { name: /Actions for version 2/ })).toBeVisible();
  await page.getByRole('button', { name: /Actions for version 2/ }).click();
  const timelineEntry = page.getByRole('menuitem', { name: 'Timeline' });
  await expect(timelineEntry).toBeVisible();
  await expect(timelineEntry).toBeEnabled();
});

test('@mobile-webkit mobile Safari offers a fresh tap after sharing the fetched export needs activation', async ({
  authenticatedPage: page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile-safari', 'Uses iOS Safari file sharing behavior.');
  await page.addInitScript(() => {
    const probe = { shareCount: 0, filenames: [] as string[] };
    Object.defineProperty(window, '__timelineShareProbe', { configurable: true, value: probe });
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      value: () => true,
    });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: ShareData) => {
        probe.shareCount += 1;
        const file = data.files?.[0];
        if (file) probe.filenames.push(file.name);
        if (probe.shareCount === 1) throw new DOMException('Activation expired', 'NotAllowedError');
        if (probe.shareCount === 2) throw new DOMException('Share cancelled', 'AbortError');
      },
    });
  });
  await stubStudio(page, true, true);
  await createStudioTrack(page, {
    projectName: 'Timeline export retry',
    trackTitle: 'Timeline track',
  });
  const requests = await installTimelineApi(page);

  await page.getByRole('link', { name: 'Review timing' }).click();
  await page.getByRole('button', { name: 'Versions: 1' }).click();
  await page.getByRole('button', { name: /Actions for v1/ }).click();
  await page.getByRole('menuitem', { name: 'Export LRC' }).click();

  const readyDialog = page.getByRole('dialog', { name: 'The timeline export is ready.' });
  await expect(readyDialog).toContainText('Timeline track - v2 - t1.lrc');
  await expect(readyDialog).toBeVisible();
  await readyDialog.getByRole('button', { name: 'Save' }).click();
  await expect(readyDialog).toBeVisible();
  await readyDialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Timeline export saved.')).toBeVisible();
  await expect(page.getByText("Lines left out because they aren't timed: 1")).toBeVisible();
  expect(requests.exportRequests).toHaveLength(1);
  const shareProbe = await page.evaluate(() => {
    const probe = (
      window as unknown as Window & {
        __timelineShareProbe: { shareCount: number; filenames: string[] };
      }
    ).__timelineShareProbe;
    return probe;
  });
  expect(shareProbe.shareCount).toBe(3);
  expect(shareProbe.filenames).toEqual([
    'Timeline track - v2 - t1.lrc',
    'Timeline track - v2 - t1.lrc',
    'Timeline track - v2 - t1.lrc',
  ]);
});
