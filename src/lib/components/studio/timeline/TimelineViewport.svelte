<script lang="ts">
  import { createQueries, createQuery } from '@tanstack/svelte-query';
  import { onMount } from 'svelte';
  import type { components } from '$lib/api/types';
  import { detailPeaksChunkQueryOptions, peaksQueryOptions } from '$lib/media/peaks';
  import { ApiRequestError } from '$lib/api/errors';
  import {
    detailChunksForWindow,
    msToPx,
    pxToMs,
    timelineContentWidth,
    visibleTimelineWindow,
  } from '$lib/studio/timeline/viewport';
  import type { TimelineZoom } from '$lib/studio/timeline/viewport';
  import SectionLane from './SectionLane.svelte';
  import LineLane from './LineLane.svelte';
  import * as m from '$paraglide/messages';

  type PlanSection = components['schemas']['PlanSection'];
  type SectionSpan = components['schemas']['SectionSpan'];
  type LineSpan = components['schemas']['LineSpan'];
  type DetailPeaks = components['schemas']['AudioDetailPeaksResponse'];

  let {
    assetRef,
    durationMs,
    currentMs,
    sections,
    sectionSpans,
    lineSpans,
    onseek,
    zoom = $bindable<TimelineZoom>(1),
    follow = $bindable(true),
  }: {
    assetRef: string;
    durationMs: number;
    currentMs: number;
    sections: PlanSection[];
    sectionSpans: SectionSpan[];
    lineSpans: LineSpan[];
    onseek: (milliseconds: number) => void;
    zoom?: TimelineZoom;
    follow?: boolean;
  } = $props();

  const overview = createQuery(() => ({
    ...peaksQueryOptions(assetRef),
    enabled: Boolean(assetRef),
  }));
  let scroller = $state<HTMLDivElement>();
  let canvas = $state<HTMLCanvasElement>();
  let viewportWidth = $state(640);
  let scrollLeft = $state(0);
  let programmaticScroll = false;
  const contentWidth = $derived(timelineContentWidth(viewportWidth, zoom));
  const visible = $derived(
    visibleTimelineWindow(scrollLeft, viewportWidth, durationMs, viewportWidth, zoom),
  );
  const chunks = $derived(
    zoom === 1 ? [] : detailChunksForWindow(visible.startMs, visible.endMs, durationMs),
  );
  const details = createQueries(() => ({
    queries: chunks.map((chunk) => detailPeaksChunkQueryOptions(assetRef, chunk)),
  }));
  const detailResults = $derived(Array.from(details));
  const detailNotReady = $derived(
    detailResults.some(
      (query) => query.error instanceof ApiRequestError && query.error.status_code === 409,
    ),
  );
  const failedChunks = $derived(
    chunks.filter((_, index) => {
      const error = detailResults[index]?.error;
      return (
        error !== undefined && !(error instanceof ApiRequestError && error.status_code === 409)
      );
    }),
  );
  const overviewError = $derived(overview.isRefetchError && overview.data !== undefined);

  onMount(() => {
    if (!scroller) return;
    viewportWidth = scroller.clientWidth || viewportWidth;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width && width > 0) viewportWidth = width;
    });
    observer.observe(scroller);
    return () => observer.disconnect();
  });

  $effect(() => {
    const current = currentMs;
    const autoFollow = follow;
    const width = viewportWidth;
    const activeScroller = scroller;
    if (!autoFollow || !activeScroller || width <= 0) return;
    const playheadPx = msToPx(current, durationMs, width, zoom);
    if (playheadPx < activeScroller.scrollLeft || playheadPx > activeScroller.scrollLeft + width) {
      programmaticScroll = true;
      activeScroller.scrollLeft = Math.max(0, playheadPx - width * 0.5);
      scrollLeft = activeScroller.scrollLeft;
      setTimeout(() => (programmaticScroll = false), 0);
    }
  });

  $effect(() => {
    const width = contentWidth;
    const overviewPeaks = overview.data?.peaks ?? [];
    const chunkResults = detailResults;
    const useOverview = zoom === 1 || detailNotReady;
    const activeCanvas = canvas;
    if (!activeCanvas || width <= 0) return;
    const height = 180;
    const dpr = window.devicePixelRatio || 1;
    activeCanvas.width = Math.max(1, Math.ceil(width * dpr));
    activeCanvas.height = height * dpr;
    activeCanvas.style.width = `${width}px`;
    activeCanvas.style.height = `${height}px`;
    const context = activeCanvas.getContext('2d');
    if (!context) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);
    context.strokeStyle = 'rgba(128, 146, 168, 0.55)';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(0, height / 2);
    context.lineTo(width, height / 2);
    context.stroke();
    drawPeakPairs(context, overviewPeaks, width, durationMs, height, 1024);
    if (!useOverview) {
      chunkResults.forEach((query, index) => {
        if (query.data) {
          drawDetail(context, query.data as DetailPeaks, width, durationMs, height);
        } else if (
          query.error &&
          !(query.error instanceof ApiRequestError && query.error.status_code === 409)
        ) {
          const start = chunks[index] * 60_000;
          const end = Math.min(durationMs, start + 60_000);
          context.strokeStyle = 'rgba(148, 163, 184, 0.55)';
          context.beginPath();
          context.moveTo(msToPx(start, durationMs, width), height / 2);
          context.lineTo(msToPx(end, durationMs, width), height / 2);
          context.stroke();
        }
      });
    }
  });

  function drawPeakPairs(
    context: CanvasRenderingContext2D,
    peaks: readonly number[],
    width: number,
    duration: number,
    height: number,
    buckets: number,
  ) {
    if (peaks.length < 2 || duration <= 0) return;
    context.strokeStyle = 'rgba(112, 175, 226, 0.85)';
    context.lineWidth = Math.max(1, Math.min(2, width / buckets));
    context.beginPath();
    const center = height / 2;
    const amplitude = height * 0.34;
    for (let index = 0; index < Math.floor(peaks.length / 2); index += 1) {
      const x = ((index + 0.5) / buckets) * width;
      const min = (peaks[index * 2] ?? 0) / 128;
      const max = (peaks[index * 2 + 1] ?? 0) / 128;
      context.moveTo(x, center - max * amplitude);
      context.lineTo(x, center - min * amplitude);
    }
    context.stroke();
  }

  function drawDetail(
    context: CanvasRenderingContext2D,
    detail: DetailPeaks,
    width: number,
    duration: number,
    height: number,
  ) {
    if (detail.peaks.length < 2 || duration <= 0) return;
    context.strokeStyle = 'rgba(112, 175, 226, 0.95)';
    context.lineWidth = Math.max(1, msToPx(detail.bucket_ms, duration, width));
    context.beginPath();
    const center = height / 2;
    const amplitude = height * 0.4;
    for (let index = 0; index < Math.floor(detail.peaks.length / 2); index += 1) {
      const time = (detail.from_bucket + index) * detail.bucket_ms;
      const x = msToPx(time, duration, width);
      const min = (detail.peaks[index * 2] ?? 0) / 128;
      const max = (detail.peaks[index * 2 + 1] ?? 0) / 128;
      context.moveTo(x, center - max * amplitude);
      context.lineTo(x, center - min * amplitude);
    }
    context.stroke();
  }

  function handleClick(event: MouseEvent) {
    const bounds =
      event.currentTarget instanceof HTMLElement
        ? event.currentTarget.getBoundingClientRect()
        : null;
    if (!bounds || !scroller) return;
    const x = event.clientX - bounds.left;
    onseek(Math.max(0, Math.min(durationMs, pxToMs(x, durationMs, viewportWidth, zoom))));
  }

  function handleScroll() {
    if (!scroller) return;
    scrollLeft = scroller.scrollLeft;
    if (!programmaticScroll) follow = false;
  }

  function handleWheel(event: WheelEvent) {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      follow = false;
      const levels: TimelineZoom[] = [1, 2, 4, 8, 16];
      const index = levels.indexOf(zoom);
      zoom = levels[Math.max(0, Math.min(levels.length - 1, index + (event.deltaY > 0 ? -1 : 1)))];
      return;
    }
    follow = false;
  }

  function retryDetails() {
    detailResults.forEach((query) => {
      if (
        query.error &&
        !(query.error instanceof ApiRequestError && query.error.status_code === 409)
      ) {
        void query.refetch();
      }
    });
  }
</script>

<section class="min-w-0" aria-label={m.studio_timeline_waveform()}>
  {#if overviewError}
    <div
      class="mb-2 flex items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning"
      role="status"
    >
      <span>{m.studio_timeline_waveform_retry()}</span>
      <button type="button" class="font-semibold underline" onclick={() => void overview.refetch()}
        >{m.common_retry()}</button
      >
    </div>
  {/if}
  {#if detailNotReady}
    <p
      class="mb-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-warning"
      role="status"
    >
      {m.studio_timeline_detail_not_ready()}
    </p>
  {/if}
  {#if failedChunks.length > 0}
    <div
      class="mb-2 flex items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs text-warning"
      role="status"
    >
      <span>{m.studio_timeline_detail_retry()}</span>
      <button type="button" class="font-semibold underline" onclick={retryDetails}
        >{m.common_retry()}</button
      >
    </div>
  {/if}
  <div
    bind:this={scroller}
    class="timeline-scroll overflow-x-auto rounded-xl border border-border bg-surface/60"
    onscroll={handleScroll}
    onwheel={handleWheel}
  >
    <div
      class="relative h-[180px]"
      style="width: {Math.max(viewportWidth, contentWidth)}px"
      onclick={handleClick}
      role="presentation"
    >
      <canvas bind:this={canvas} class="absolute inset-0" aria-hidden="true"></canvas>
      <SectionLane {sections} spans={sectionSpans} {durationMs} widthPx={contentWidth} />
      <LineLane spans={lineSpans} {durationMs} widthPx={contentWidth} />
      <span
        class="pointer-events-none absolute bottom-0 top-0 z-10 w-0.5 bg-danger"
        style="left: {msToPx(currentMs, durationMs, contentWidth)}px"
        aria-hidden="true"
      ></span>
    </div>
  </div>
</section>
