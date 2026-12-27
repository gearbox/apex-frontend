import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { server } from '../../../../mocks/server';
import { detailPeaksNotReadyHandler } from '../../../../mocks/handlers/library';
import { makeDetailPeaks } from '../../../../mocks/factories/studio';
import type { LineSpan, SectionSpan } from '$lib/studio/timeline/document';
import type { SectionLaneEditing } from '$lib/studio/timeline/laneEditing';
import type { PlanSection } from '$lib/studio/timeline/order';
import TimelineViewport from './TimelineViewport.svelte';
import * as m from '$paraglide/messages';

type ViewportProps = {
  assetRef: string;
  durationMs: number;
  currentMs: number;
  sections: PlanSection[];
  sectionSpans: SectionSpan[];
  lineSpans: LineSpan[];
  editing?: SectionLaneEditing;
  onseek: ReturnType<typeof vi.fn>;
  zoom: 1 | 2 | 4 | 8 | 16;
};

let currentStrokeStyle = '';
const overviewStrokeXs: number[] = [];
const detailStrokeXs: number[] = [];
const moveTo = vi.fn((x: number) => {
  if (currentStrokeStyle === 'rgba(112, 175, 226, 0.85)') overviewStrokeXs.push(x);
  if (currentStrokeStyle === 'rgba(112, 175, 226, 0.95)') detailStrokeXs.push(x);
});
const clearRect = vi.fn(() => {
  moveTo.mockClear();
  overviewStrokeXs.length = 0;
  detailStrokeXs.length = 0;
});
const context = {
  get strokeStyle() {
    return currentStrokeStyle;
  },
  set strokeStyle(value: string | CanvasGradient | CanvasPattern) {
    currentStrokeStyle = typeof value === 'string' ? value : '';
  },
  setTransform: vi.fn(),
  clearRect,
  beginPath: vi.fn(),
  moveTo,
  lineTo: vi.fn(),
  stroke: vi.fn(),
} as unknown as CanvasRenderingContext2D;

function mount(
  zoom: 1 | 2 | 4 | 8 | 16,
  durationMs = 180_000,
  overrides: Partial<ViewportProps> = {},
) {
  const componentProps: ViewportProps = {
    assetRef: 'upload:timeline-viewport',
    durationMs,
    currentMs: 0,
    sections: [],
    sectionSpans: [],
    lineSpans: [],
    onseek: vi.fn(),
    zoom,
    ...overrides,
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const props = {
    component: TimelineViewport as Component<object>,
    componentProps,
    client,
  };
  const mounted = render(QueryHarness, { props });
  return {
    ...mounted,
    client,
    onseek: componentProps.onseek,
    setCurrentMs: (currentMs: number, changes: Partial<ViewportProps> = {}) =>
      mounted.rerender({ ...props, componentProps: { ...componentProps, currentMs, ...changes } }),
  };
}

beforeEach(() => {
  moveTo.mockClear();
  clearRect.mockClear();
  overviewStrokeXs.length = 0;
  detailStrokeXs.length = 0;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
    window.setTimeout(() => callback(performance.now()), 0),
  );
  vi.stubGlobal('cancelAnimationFrame', (handle: number) => window.clearTimeout(handle));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
});

afterEach(() => {
  cleanup();
  server.resetHandlers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('TimelineViewport', () => {
  it('uses overview peaks at Fit and requests only visible detail chunks when zoomed', async () => {
    const windows: number[] = [];
    server.use(
      http.get(`${BASE}/v1/library/assets/:asset_ref/peaks`, ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get('level') !== 'detail') {
          return HttpResponse.json({
            version: 1,
            buckets: 1024,
            level: 'overview',
            peaks: Array(2048).fill(0),
          });
        }
        const fromMs = Number(url.searchParams.get('from_ms'));
        windows.push(fromMs);
        return HttpResponse.json(makeDetailPeaks(fromMs / 20, 9000, 3000));
      }),
    );
    const fit = mount(1);
    await waitFor(() => expect(windows).toEqual([]));
    fit.unmount();

    mount(4);
    await waitFor(() => expect(windows).toContain(0));
    const scroller = document.querySelector('.timeline-scroll');
    if (!(scroller instanceof HTMLDivElement))
      throw new Error('Timeline scroller was not rendered.');
    scroller.scrollLeft = 1100;
    await fireEvent.scroll(scroller);
    await waitFor(() => expect(windows).toEqual([0, 60_000, 120_000]));
    expect(windows).not.toContain(180_000);
  });

  it('shows no failure notice when every chunk loads', async () => {
    let requests = 0;
    server.use(
      http.get(`${BASE}/v1/library/assets/:asset_ref/peaks`, ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get('level') !== 'detail') {
          return HttpResponse.json({
            version: 1,
            buckets: 1024,
            level: 'overview',
            peaks: Array(2048).fill(1),
          });
        }
        requests += 1;
        return HttpResponse.json(makeDetailPeaks());
      }),
    );
    mount(4);
    await waitFor(() => expect(requests).toBe(1));
    await waitFor(() => expect(moveTo.mock.calls.length).toBeGreaterThan(1500));
    expect(screen.queryByText(m.studio_timeline_detail_retry())).toBeNull();
  });

  it('offers retry when the first overview load fails', async () => {
    let requests = 0;
    let shouldFail = true;
    server.use(
      http.get(`${BASE}/v1/library/assets/:asset_ref/peaks`, () => {
        requests += 1;
        if (shouldFail) {
          return HttpResponse.json(
            { error: 'server_error', message: 'Failed', status_code: 500 },
            { status: 500 },
          );
        }
        return HttpResponse.json({
          version: 1,
          buckets: 1024,
          level: 'overview',
          peaks: Array(2048).fill(1),
        });
      }),
    );
    mount(1);

    await waitFor(() => expect(requests).toBe(2), { timeout: 3000 });
    await screen.findByText(m.studio_timeline_waveform_retry());
    shouldFail = false;
    await fireEvent.click(screen.getByRole('button', { name: m.common_retry() }));

    await waitFor(() => expect(requests).toBe(3));
    await waitFor(() => expect(screen.queryByText(m.studio_timeline_waveform_retry())).toBeNull());
    await waitFor(() => expect(overviewStrokeXs.length).toBeGreaterThan(0));
  });

  it('keeps cached peaks when an overview refetch fails', async () => {
    let requests = 0;
    server.use(
      http.get(`${BASE}/v1/library/assets/:asset_ref/peaks`, () => {
        requests += 1;
        return requests === 1
          ? HttpResponse.json({
              version: 1,
              buckets: 1024,
              level: 'overview',
              peaks: Array(2048).fill(1),
            })
          : HttpResponse.json(
              { error: 'server_error', message: 'Failed', status_code: 500 },
              { status: 500 },
            );
      }),
    );
    const mounted = mount(1);

    await waitFor(() => expect(requests).toBe(1));
    await waitFor(() => expect(overviewStrokeXs.length).toBeGreaterThan(0));
    await mounted.client.invalidateQueries({
      queryKey: ['library', 'peaks', 'upload:timeline-viewport'],
    });

    await waitFor(() => expect(requests).toBe(3), { timeout: 5000 });
    await screen.findByText(m.studio_timeline_waveform_retry());
    expect(overviewStrokeXs.length).toBeGreaterThan(0);
  });

  it('retry refetches only failed chunks and clears the notice', async () => {
    let requests = 0;
    server.use(
      http.get(`${BASE}/v1/library/assets/:asset_ref/peaks`, ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get('level') !== 'detail') {
          return HttpResponse.json({
            version: 1,
            buckets: 1024,
            level: 'overview',
            peaks: Array(2048).fill(1),
          });
        }
        requests += 1;
        if (requests === 1) {
          return HttpResponse.json(
            { error: 'server_error', message: 'Failed', status_code: 500 },
            { status: 500 },
          );
        }
        return HttpResponse.json(makeDetailPeaks());
      }),
    );
    mount(4);
    await screen.findByText(m.studio_timeline_detail_retry());
    await fireEvent.click(screen.getByRole('button', { name: m.common_retry() }));
    await waitFor(() => expect(requests).toBe(2));
    await waitFor(() => expect(screen.queryByText(m.studio_timeline_detail_retry())).toBeNull());
  });

  it('keeps the canvas viewport-sized at 16× and draws within its bounds', async () => {
    server.use(
      http.get(`${BASE}/v1/library/assets/:asset_ref/peaks`, ({ request }) => {
        const url = new URL(request.url);
        return url.searchParams.get('level') === 'detail'
          ? HttpResponse.json(makeDetailPeaks())
          : HttpResponse.json({
              version: 1,
              buckets: 1024,
              level: 'overview',
              peaks: Array(2048).fill(1),
            });
      }),
    );
    moveTo.mockClear();
    mount(16);
    const canvas = document.querySelector('canvas');
    if (!(canvas instanceof HTMLCanvasElement))
      throw new Error('Waveform canvas was not rendered.');
    await waitFor(() => expect(canvas.width).toBeGreaterThan(0));
    const dpr = window.devicePixelRatio || 1;
    expect(canvas.width).toBeLessThanOrEqual(640 * dpr);
    await waitFor(() => expect(moveTo).toHaveBeenCalled());
    for (const [x] of moveTo.mock.calls) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(640);
    }
  });

  it('skips overview where detail is loaded', async () => {
    server.use(
      http.get(`${BASE}/v1/library/assets/:asset_ref/peaks`, ({ request }) => {
        const url = new URL(request.url);
        return url.searchParams.get('level') === 'detail'
          ? HttpResponse.json(makeDetailPeaks())
          : HttpResponse.json({
              version: 1,
              buckets: 1024,
              level: 'overview',
              peaks: Array(2048).fill(1),
            });
      }),
    );
    moveTo.mockClear();
    mount(4);
    await waitFor(() => expect(moveTo.mock.calls.length).toBeGreaterThan(1500));
    expect(moveTo.mock.calls.some(([x]) => Math.abs(x - 1.25) < 0.01)).toBe(false);
  });

  it('a pending chunk keeps its overview', async () => {
    let markSecondChunkStarted!: () => void;
    const secondChunkStarted = new Promise<void>((resolve) => {
      markSecondChunkStarted = resolve;
    });
    let releaseSecondChunk!: () => void;
    const secondChunkGate = new Promise<void>((resolve) => {
      releaseSecondChunk = resolve;
    });
    server.use(
      http.get(`${BASE}/v1/library/assets/:asset_ref/peaks`, async ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get('level') !== 'detail') {
          return HttpResponse.json({
            version: 1,
            buckets: 1024,
            level: 'overview',
            peaks: Array(2048).fill(1),
          });
        }
        const fromMs = Number(url.searchParams.get('from_ms'));
        if (fromMs === 60_000) {
          markSecondChunkStarted();
          await secondChunkGate;
          return HttpResponse.json(makeDetailPeaks(3000, 24_000, 3000));
        }
        return HttpResponse.json(makeDetailPeaks(0, 24_000, 3000));
      }),
    );
    mount(4, 480_000);
    await secondChunkStarted;
    await waitFor(() => expect(overviewStrokeXs.some((x) => x > 320 && x < 640)).toBe(true));

    releaseSecondChunk();
    await waitFor(() => {
      expect(overviewStrokeXs.some((x) => x > 320 && x < 640)).toBe(false);
      expect(detailStrokeXs.some((x) => x > 320 && x < 640)).toBe(true);
    });
  });

  it('follow survives its own scroll and turns off on wheel input', async () => {
    server.use(
      http.get(`${BASE}/v1/library/assets/:asset_ref/peaks`, () =>
        HttpResponse.json({ version: 1, buckets: 1024, level: 'overview', peaks: [] }),
      ),
    );
    const mounted = mount(4);
    const scroller = document.querySelector('.timeline-scroll');
    if (!(scroller instanceof HTMLDivElement))
      throw new Error('Timeline scroller was not rendered.');

    await mounted.setCurrentMs(60_000);
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    await fireEvent.scroll(scroller);
    const firstScroll = scroller.scrollLeft;
    expect(firstScroll).toBeGreaterThan(0);

    await mounted.setCurrentMs(120_000);
    expect(scroller.scrollLeft).toBeGreaterThan(firstScroll);

    await fireEvent.wheel(scroller, { deltaX: 20 });
    const userScroll = scroller.scrollLeft;
    await mounted.setCurrentMs(180_000);
    expect(scroller.scrollLeft).toBe(userScroll);
  });

  it('vertical wheel and swipe keep Follow', async () => {
    server.use(
      http.get(`${BASE}/v1/library/assets/:asset_ref/peaks`, () =>
        HttpResponse.json({ version: 1, buckets: 1024, level: 'overview', peaks: [] }),
      ),
    );
    const checkVerticalInput = async (input: (target: HTMLDivElement) => void | Promise<void>) => {
      const mounted = mount(4);
      const target = document.querySelector('.timeline-scroll');
      if (!(target instanceof HTMLDivElement))
        throw new Error('Timeline scroller was not rendered.');
      await mounted.setCurrentMs(60_000);
      const before = target.scrollLeft;
      await input(target);
      await mounted.setCurrentMs(120_000);
      expect(target.scrollLeft).toBeGreaterThan(before);
      cleanup();
    };
    await checkVerticalInput((target) => {
      fireEvent.wheel(target, { deltaY: 120, deltaX: 0 });
    });
    await checkVerticalInput(async (target) => {
      await fireEvent.touchStart(target, {
        touches: [{ identifier: 1, target, clientX: 100, clientY: 100 }],
      });
      await fireEvent.touchMove(target, {
        touches: [{ identifier: 1, target, clientX: 105, clientY: 160 }],
      });
      await fireEvent.touchEnd(target, { touches: [], changedTouches: [] });
    });
  });

  it('horizontal wheel, Shift+wheel and horizontal swipe turn Follow off', async () => {
    server.use(
      http.get(`${BASE}/v1/library/assets/:asset_ref/peaks`, () =>
        HttpResponse.json({ version: 1, buckets: 1024, level: 'overview', peaks: [] }),
      ),
    );
    const checkHorizontalInput = async (
      input: (target: HTMLDivElement) => void | Promise<void>,
    ) => {
      const mounted = mount(4);
      const target = document.querySelector('.timeline-scroll');
      if (!(target instanceof HTMLDivElement))
        throw new Error('Timeline scroller was not rendered.');
      await mounted.setCurrentMs(60_000);
      const before = target.scrollLeft;
      await input(target);
      await mounted.setCurrentMs(120_000);
      expect(target.scrollLeft).toBe(before);
      cleanup();
    };

    await checkHorizontalInput((target) => {
      fireEvent.wheel(target, { deltaX: 120, deltaY: 0 });
    });
    await checkHorizontalInput((target) => {
      fireEvent.wheel(target, { shiftKey: true, deltaX: 0, deltaY: 120 });
    });
    await checkHorizontalInput(async (target) => {
      await fireEvent.touchStart(target, {
        touches: [{ identifier: 1, target, clientX: 100, clientY: 100 }],
      });
      await fireEvent.touchMove(target, {
        touches: [{ identifier: 1, target, clientX: 160, clientY: 105 }],
      });
      await fireEvent.touchEnd(target, { touches: [], changedTouches: [] });
    });
  });

  it('zooming with Ctrl+wheel keeps Follow', async () => {
    server.use(
      http.get(`${BASE}/v1/library/assets/:asset_ref/peaks`, () =>
        HttpResponse.json({ version: 1, buckets: 1024, level: 'overview', peaks: [] }),
      ),
    );
    const mounted = mount(4);
    const scroller = document.querySelector('.timeline-scroll');
    if (!(scroller instanceof HTMLDivElement))
      throw new Error('Timeline scroller was not rendered.');

    await fireEvent.wheel(scroller, { ctrlKey: true, deltaY: -120, deltaX: 0 });
    await mounted.setCurrentMs(60_000);

    expect(scroller.scrollLeft).toBeGreaterThan(0);
  });

  it('seeking by click keeps Follow', async () => {
    server.use(
      http.get(`${BASE}/v1/library/assets/:asset_ref/peaks`, () =>
        HttpResponse.json({ version: 1, buckets: 1024, level: 'overview', peaks: [] }),
      ),
    );
    const mounted = mount(4);
    const scroller = document.querySelector('.timeline-scroll');
    if (!(scroller instanceof HTMLDivElement))
      throw new Error('Timeline scroller was not rendered.');
    const content = scroller.firstElementChild;
    if (!(content instanceof HTMLDivElement)) throw new Error('Timeline content was not rendered.');

    await fireEvent.pointerDown(content);
    await fireEvent.click(content, { clientX: 100 });
    expect(mounted.onseek).toHaveBeenCalled();
    await mounted.setCurrentMs(60_000);

    expect(scroller.scrollLeft).toBeGreaterThan(0);
  });

  it('pointerdown on the scroller itself turns Follow off', async () => {
    server.use(
      http.get(`${BASE}/v1/library/assets/:asset_ref/peaks`, () =>
        HttpResponse.json({ version: 1, buckets: 1024, level: 'overview', peaks: [] }),
      ),
    );
    const mounted = mount(4);
    const scroller = document.querySelector('.timeline-scroll');
    if (!(scroller instanceof HTMLDivElement))
      throw new Error('Timeline scroller was not rendered.');

    await fireEvent.pointerDown(scroller);
    await mounted.setCurrentMs(60_000);

    expect(scroller.scrollLeft).toBe(0);
  });

  it('selecting or dragging a section neither seeks nor lets Follow move the view', async () => {
    HTMLElement.prototype.setPointerCapture = vi.fn();
    server.use(
      http.get(`${BASE}/v1/library/assets/:asset_ref/peaks`, () =>
        HttpResponse.json({ version: 1, buckets: 1024, level: 'overview', peaks: [] }),
      ),
    );
    const editing = {
      selectedId: 'verse',
      onselect: vi.fn(),
      ondragstart: vi.fn(),
      ondrag: vi.fn(),
      ondragend: vi.fn(),
    };
    const mounted = mount(4, 180_000, {
      sections: [{ id: 'verse', kind: 'verse', label: 'Verse', delivery: [], instrumental: false }],
      sectionSpans: [{ section_id: 'verse', start_ms: 0, end_ms: 90_000 }],
      editing,
    });
    const scroller = document.querySelector<HTMLElement>('.timeline-scroll')!;
    const handle = document.querySelector<HTMLElement>('[data-boundary-handle="end"]')!;
    await fireEvent.click(screen.getByRole('button', { name: 'Verse' }));
    expect(editing.onselect).toHaveBeenCalledWith('verse');

    const pointer = { pointerId: 1, isPrimary: true, button: 0 };
    await fireEvent.pointerDown(handle, { ...pointer, clientX: 100 });
    await mounted.setCurrentMs(60_000);
    expect(scroller.scrollLeft).toBe(0);
    await fireEvent.pointerUp(handle, { ...pointer, clientX: 100 });
    await fireEvent.click(handle);
    expect(mounted.onseek).not.toHaveBeenCalled();
    await mounted.setCurrentMs(61_000);
    expect(scroller.scrollLeft).toBeGreaterThan(0);

    // Edit mode ends under a held pointer: the drag is over, and Follow works again.
    await mounted.setCurrentMs(0);
    expect(scroller.scrollLeft).toBe(0);
    await fireEvent.pointerDown(document.querySelector('[data-boundary-handle="end"]')!, {
      ...pointer,
      clientX: 100,
    });
    await mounted.setCurrentMs(0, { editing: undefined });
    await mounted.setCurrentMs(60_000, { editing: undefined });
    expect(scroller.scrollLeft).toBeGreaterThan(0);
    Reflect.deleteProperty(HTMLElement.prototype, 'setPointerCapture');
  });

  it('falls back to overview and shows one notice when detail peaks are not ready', async () => {
    server.use(detailPeaksNotReadyHandler);
    mount(4);
    await screen.findByText(m.studio_timeline_detail_not_ready());
    expect(screen.getAllByText(m.studio_timeline_detail_not_ready())).toHaveLength(1);
    expect(screen.queryByText(m.studio_timeline_detail_retry())).toBeNull();
  });
});
