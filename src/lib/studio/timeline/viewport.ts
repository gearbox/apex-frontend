const DETAIL_PEAK_CHUNK_MS = 60_000;

export type TimelineZoom = 1 | 2 | 4 | 8 | 16;

/** Width in pixels for the whole audio at a given fit-relative zoom. */
export function timelineContentWidth(viewportWidth: number, zoom: TimelineZoom): number {
  return Math.max(0, viewportWidth) * zoom;
}

/** Convert a timeline time to a pixel position in the whole-song viewport. */
export function msToPx(
  milliseconds: number,
  durationMs: number,
  viewportWidth: number,
  zoom: TimelineZoom = 1,
): number {
  if (durationMs <= 0 || viewportWidth <= 0) return 0;
  return (milliseconds / durationMs) * timelineContentWidth(viewportWidth, zoom);
}

/** Convert a pixel position in the whole-song viewport to timeline milliseconds. */
export function pxToMs(
  pixels: number,
  durationMs: number,
  viewportWidth: number,
  zoom: TimelineZoom = 1,
): number {
  const contentWidth = timelineContentWidth(viewportWidth, zoom);
  if (contentWidth <= 0 || durationMs <= 0) return 0;
  return (pixels / contentWidth) * durationMs;
}

export interface VisibleTimelineWindow {
  startMs: number;
  endMs: number;
}

/** The time range a detail response covers: its own buckets, never the song's total. */
export function detailLoadedRange(detail: {
  from_bucket: number;
  bucket_ms: number;
  peaks: readonly number[];
}) {
  const buckets = Math.floor(detail.peaks.length / 2);
  return {
    startMs: detail.from_bucket * detail.bucket_ms,
    endMs: (detail.from_bucket + buckets) * detail.bucket_ms,
  };
}

/** Find the half-open audio-time window visible in a horizontally scrolled viewport. */
export function visibleTimelineWindow(
  scrollLeft: number,
  clientWidth: number,
  durationMs: number,
  viewportWidth: number,
  zoom: TimelineZoom,
): VisibleTimelineWindow {
  if (durationMs <= 0 || viewportWidth <= 0 || zoom <= 0) return { startMs: 0, endMs: 0 };
  const scale = durationMs / timelineContentWidth(viewportWidth, zoom);
  return {
    startMs: Math.max(0, Math.min(durationMs, scrollLeft * scale)),
    endMs: Math.max(0, Math.min(durationMs, (scrollLeft + clientWidth) * scale)),
  };
}

/** Return only the 60-second detail chunks touched by a half-open visible window. */
export function detailChunksForWindow(
  startMs: number,
  endMs: number,
  durationMs = Number.POSITIVE_INFINITY,
): number[] {
  const start = Math.max(0, startMs);
  const end = Math.min(Math.max(0, endMs), durationMs);
  if (end <= start) return [];
  const first = Math.floor(start / DETAIL_PEAK_CHUNK_MS);
  const last = Math.ceil(end / DETAIL_PEAK_CHUNK_MS) - 1;
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => first + index);
}
