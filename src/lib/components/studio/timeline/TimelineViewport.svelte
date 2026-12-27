<script lang="ts">
  import { createQueries, createQuery } from '@tanstack/svelte-query';
  import { onMount } from 'svelte';
  import type { components } from '$lib/api/types';
  import { detailPeaksChunkQueryOptions, peaksQueryOptions } from '$lib/media/peaks';
  import { ApiRequestError } from '$lib/api/errors';
  import {
    detailChunksForWindow,
    detailLoadedRange,
    msToPx,
    pxToMs,
    timelineContentWidth,
    visibleTimelineWindow,
  } from '$lib/studio/timeline/viewport';
  import type { TimelineZoom } from '$lib/studio/timeline/viewport';
  import type { LineSpan, SectionSpan } from '$lib/studio/timeline/document';
  import type { SectionLaneEditing } from '$lib/studio/timeline/laneEditing';
  import SectionLane from './SectionLane.svelte';
  import LineLane from './LineLane.svelte';
  import * as m from '$paraglide/messages';

  type PlanSection = components['schemas']['PlanSection'];
  type DetailPeaks = components['schemas']['AudioDetailPeaksResponse'];
  type DetailQuerySnapshot = { data: DetailPeaks | undefined; error: unknown; isError: boolean };

  let {
    assetRef,
    durationMs,
    currentMs,
    sections,
    sectionSpans,
    lineSpans,
    editing,
    onseek,
    zoom = $bindable<TimelineZoom>(1),
    follow = $bindable(true),
  }: {
    assetRef: string;
    durationMs: number;
    currentMs: number;
    sections: PlanSection[];
    sectionSpans: readonly SectionSpan[];
    lineSpans: readonly LineSpan[];
    editing?: SectionLaneEditing;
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
  let expectedScrollLeft: number | null = null;
  /** A held boundary keeps the view still: Follow must not page it away under the pointer. */
  let dragging = $state(false);
  let touchStart: { x: number; y: number } | undefined;
  let drawFrame = 0;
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
  const laneEditing = $derived<SectionLaneEditing | undefined>(
    editing && {
      ...editing,
      ondragstart: () => {
        dragging = true;
        editing.ondragstart();
      },
      ondragend: (keep) => {
        dragging = false;
        editing.ondragend(keep);
      },
    },
  );
  $effect(() => {
    // Edit mode can end during a drag; then nobody reports its end.
    if (!editing) dragging = false;
  });
  const detailResults = $derived(Array.from(details));
  const detailNotReady = $derived(detailResults.some(isNotReady));
  const failedChunks = $derived(
    chunks.filter((_, index) => {
      const query = detailResults[index];
      return query ? isChunkFailure(query) : false;
    }),
  );
  const overviewError = $derived(overview.isError);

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
    if (!autoFollow || dragging || !activeScroller || width <= 0) return;
    const playheadPx = msToPx(current, durationMs, width, zoom);
    if (playheadPx < activeScroller.scrollLeft || playheadPx > activeScroller.scrollLeft + width) {
      activeScroller.scrollLeft = Math.max(0, playheadPx - width * 0.5);
      scrollLeft = activeScroller.scrollLeft;
      expectedScrollLeft = activeScroller.scrollLeft;
    }
  });

  $effect(() => {
    const width = viewportWidth;
    const overviewPeaks = overview.data?.peaks ?? [];
    const chunkResults: DetailQuerySnapshot[] = detailResults.map((query) => ({
      data: query.data as DetailPeaks | undefined,
      error: query.error,
      isError: query.isError,
    }));
    const activeZoom = zoom;
    const activeChunks = chunks;
    const activeVisible = visible;
    const activeScrollLeft = scrollLeft;
    const overviewOnly = detailNotReady;
    const activeCanvas = canvas;
    if (!activeCanvas || width <= 0) return;
    if (drawFrame) cancelAnimationFrame(drawFrame);
    drawFrame = requestAnimationFrame(() => {
      drawFrame = 0;
      drawWaveform(
        activeCanvas,
        width,
        overviewPeaks,
        chunkResults,
        activeZoom,
        activeChunks,
        activeVisible,
        activeScrollLeft,
        overviewOnly,
      );
    });
    return () => {
      if (drawFrame) cancelAnimationFrame(drawFrame);
      drawFrame = 0;
    };
  });

  function isNotReady(query: { isError: boolean; error: unknown }): boolean {
    return (
      query.isError &&
      query.error instanceof ApiRequestError &&
      query.error.status_code === 409 &&
      query.error.error === 'peaks_not_ready'
    );
  }

  function isChunkFailure(query: { isError: boolean; error: unknown }): boolean {
    return query.isError && !isNotReady(query);
  }

  function drawWaveform(
    activeCanvas: HTMLCanvasElement,
    width: number,
    overviewPeaks: readonly number[],
    chunkResults: readonly DetailQuerySnapshot[],
    activeZoom: TimelineZoom,
    activeChunks: readonly number[],
    activeVisible: { startMs: number; endMs: number },
    activeScrollLeft: number,
    overviewOnly: boolean,
  ) {
    const height = 180;
    const dpr = window.devicePixelRatio || 1;
    activeCanvas.width = Math.max(1, Math.floor(width * dpr));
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
    const loadedRanges = overviewOnly
      ? []
      : chunkResults.flatMap((query) => {
          const detail = query.data;
          if (!detail) return [];
          return [detailLoadedRange(detail)];
        });
    drawPeakPairs(
      context,
      overviewPeaks,
      height,
      loadedRanges,
      overviewOnly,
      activeZoom,
      activeScrollLeft,
    );
    if (!overviewOnly && activeZoom !== 1) {
      chunkResults.forEach((query, index) => {
        if (query.data) {
          drawDetail(context, query.data, height, activeZoom, activeScrollLeft);
        } else if (isChunkFailure(query)) {
          const chunk = activeChunks[index];
          if (chunk === undefined) return;
          drawFailedChunk(context, chunk, height, activeVisible, activeZoom, activeScrollLeft);
        }
      });
    }
  }

  function xForTime(
    milliseconds: number,
    activeZoom: TimelineZoom,
    activeScrollLeft: number,
  ): number {
    return msToPx(milliseconds, durationMs, viewportWidth, activeZoom) - activeScrollLeft;
  }

  function drawPeakPairs(
    context: CanvasRenderingContext2D,
    peaks: readonly number[],
    height: number,
    loadedRanges: readonly { startMs: number; endMs: number }[],
    forceOverview: boolean,
    activeZoom: TimelineZoom,
    activeScrollLeft: number,
  ) {
    if (peaks.length < 2 || durationMs <= 0) return;
    context.strokeStyle = 'rgba(112, 175, 226, 0.85)';
    context.lineWidth = 1;
    context.beginPath();
    const center = height / 2;
    const amplitude = height * 0.34;
    const buckets = Math.floor(peaks.length / 2);
    for (let index = 0; index < Math.floor(peaks.length / 2); index += 1) {
      const time = ((index + 0.5) / buckets) * durationMs;
      if (
        !forceOverview &&
        loadedRanges.some((range) => time >= range.startMs && time < range.endMs)
      )
        continue;
      const x = xForTime(time, activeZoom, activeScrollLeft);
      if (x < 0 || x > viewportWidth) continue;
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
    height: number,
    activeZoom: TimelineZoom,
    activeScrollLeft: number,
  ) {
    if (detail.peaks.length < 2 || durationMs <= 0) return;
    context.strokeStyle = 'rgba(112, 175, 226, 0.95)';
    context.lineWidth = Math.max(
      1,
      msToPx(detail.bucket_ms, durationMs, viewportWidth, activeZoom),
    );
    context.beginPath();
    const center = height / 2;
    const amplitude = height * 0.4;
    for (let index = 0; index < Math.floor(detail.peaks.length / 2); index += 1) {
      const time = (detail.from_bucket + index) * detail.bucket_ms;
      const x = xForTime(time, activeZoom, activeScrollLeft);
      if (x < 0 || x > viewportWidth) continue;
      const min = (detail.peaks[index * 2] ?? 0) / 128;
      const max = (detail.peaks[index * 2 + 1] ?? 0) / 128;
      context.moveTo(x, center - max * amplitude);
      context.lineTo(x, center - min * amplitude);
    }
    context.stroke();
  }

  function drawFailedChunk(
    context: CanvasRenderingContext2D,
    chunk: number,
    height: number,
    activeVisible: { startMs: number; endMs: number },
    activeZoom: TimelineZoom,
    activeScrollLeft: number,
  ) {
    const start = Math.max(activeVisible.startMs, chunk * 60_000);
    const end = Math.min(activeVisible.endMs, durationMs, (chunk + 1) * 60_000);
    if (end <= start) return;
    context.strokeStyle = 'rgba(148, 163, 184, 0.55)';
    context.beginPath();
    context.moveTo(Math.max(0, xForTime(start, activeZoom, activeScrollLeft)), height / 2);
    context.lineTo(
      Math.min(viewportWidth, xForTime(end, activeZoom, activeScrollLeft)),
      height / 2,
    );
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
    if (expectedScrollLeft !== null && Math.abs(scroller.scrollLeft - expectedScrollLeft) <= 1) {
      expectedScrollLeft = null;
      return;
    }
    expectedScrollLeft = null;
  }

  function handleWheel(event: WheelEvent) {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const levels: TimelineZoom[] = [1, 2, 4, 8, 16];
      const index = levels.indexOf(zoom);
      zoom = levels[Math.max(0, Math.min(levels.length - 1, index + (event.deltaY > 0 ? -1 : 1)))];
      return;
    }
    if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) follow = false;
  }

  function handlePointerDown(event: PointerEvent) {
    if (event.target === event.currentTarget) follow = false;
  }

  function handleTouchStart(event: TouchEvent) {
    const touch = event.touches[0];
    touchStart = touch ? { x: touch.clientX, y: touch.clientY } : undefined;
  }

  function handleTouchMove(event: TouchEvent) {
    if (!touchStart || dragging) return;
    const touch = event.touches[0];
    if (!touch) return;
    const deltaX = Math.abs(touch.clientX - touchStart.x);
    const deltaY = Math.abs(touch.clientY - touchStart.y);
    if (deltaX > deltaY) follow = false;
  }

  function handleTouchEnd() {
    touchStart = undefined;
  }

  function handleScrollKeydown(event: KeyboardEvent) {
    if (
      event.target === scroller &&
      ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)
    ) {
      follow = false;
    }
  }

  function retryDetails() {
    detailResults.forEach((query) => {
      if (isChunkFailure(query)) void query.refetch();
    });
  }
</script>

<svelte:window onkeydown={handleScrollKeydown} />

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
  <!-- The native overflow region is focusable so keyboard scrolling can turn Follow off. -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div
    bind:this={scroller}
    class="timeline-scroll overflow-x-auto rounded-xl border border-border bg-surface/60"
    onscroll={handleScroll}
    onwheel={handleWheel}
    onpointerdown={handlePointerDown}
    ontouchstart={handleTouchStart}
    ontouchmove={handleTouchMove}
    ontouchend={handleTouchEnd}
    ontouchcancel={handleTouchEnd}
    tabindex="0"
    role="region"
    aria-label={m.studio_timeline_waveform()}
  >
    <div
      class="relative h-[180px]"
      style="width: {Math.max(viewportWidth, contentWidth)}px"
      onclick={handleClick}
      role="presentation"
    >
      <canvas bind:this={canvas} class="sticky left-0 top-0 block" aria-hidden="true"></canvas>
      <SectionLane
        {sections}
        spans={sectionSpans}
        {durationMs}
        widthPx={contentWidth}
        editing={laneEditing}
      />
      <LineLane spans={lineSpans} {durationMs} widthPx={contentWidth} />
      <span
        class="pointer-events-none absolute bottom-0 top-0 z-10 w-0.5 bg-danger"
        style="left: {msToPx(currentMs, durationMs, contentWidth)}px"
        aria-hidden="true"
      ></span>
    </div>
  </div>
</section>
