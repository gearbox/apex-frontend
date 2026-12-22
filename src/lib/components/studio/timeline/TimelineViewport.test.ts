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
import TimelineViewport from './TimelineViewport.svelte';
import * as m from '$paraglide/messages';

type ViewportProps = {
  assetRef: string;
  durationMs: number;
  currentMs: number;
  sections: [];
  sectionSpans: [];
  lineSpans: [];
  onseek: ReturnType<typeof vi.fn>;
  zoom: 1 | 2 | 4 | 8 | 16;
};

const moveTo = vi.fn();
const clearRect = vi.fn(() => moveTo.mockClear());
const context = {
  setTransform: vi.fn(),
  clearRect,
  beginPath: vi.fn(),
  moveTo,
  lineTo: vi.fn(),
  stroke: vi.fn(),
} as unknown as CanvasRenderingContext2D;

function mount(zoom: 1 | 2 | 4 | 8 | 16, durationMs = 180_000) {
  const componentProps: ViewportProps = {
    assetRef: 'upload:timeline-viewport',
    durationMs,
    currentMs: 0,
    sections: [],
    sectionSpans: [],
    lineSpans: [],
    onseek: vi.fn(),
    zoom,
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
    setCurrentMs: (currentMs: number) =>
      mounted.rerender({ ...props, componentProps: { ...componentProps, currentMs } }),
  };
}

beforeEach(() => {
  moveTo.mockClear();
  clearRect.mockClear();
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

  it('falls back to overview and shows one notice when detail peaks are not ready', async () => {
    server.use(detailPeaksNotReadyHandler);
    mount(4);
    await screen.findByText(m.studio_timeline_detail_not_ready());
    expect(screen.getAllByText(m.studio_timeline_detail_not_ready())).toHaveLength(1);
    expect(screen.queryByText(m.studio_timeline_detail_retry())).toBeNull();
  });
});
