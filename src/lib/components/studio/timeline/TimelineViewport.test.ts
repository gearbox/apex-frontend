import { afterEach, describe, expect, it, vi } from 'vitest';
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

function mount(zoom: 1 | 2 | 4 | 8 | 16) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(QueryHarness, {
    props: {
      component: TimelineViewport as Component<object>,
      componentProps: {
        assetRef: 'upload:timeline-viewport',
        durationMs: 180_000,
        currentMs: 0,
        sections: [],
        sectionSpans: [],
        lineSpans: [],
        onseek: vi.fn(),
        zoom,
      },
      client,
    },
  });
}

const context = {
  setTransform: vi.fn(),
  clearRect: vi.fn(),
  beginPath: vi.fn(),
  moveTo: vi.fn(),
  lineTo: vi.fn(),
  stroke: vi.fn(),
} as unknown as CanvasRenderingContext2D;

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
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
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

  it('falls back to overview and shows one notice when detail peaks are not ready', async () => {
    server.use(detailPeaksNotReadyHandler);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
    mount(4);
    await screen.findByText(m.studio_timeline_detail_not_ready());
    expect(screen.getAllByText(m.studio_timeline_detail_not_ready())).toHaveLength(1);
  });
});
