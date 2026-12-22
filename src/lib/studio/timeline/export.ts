import type { TimelineFormat } from '$lib/queries/studioTimelines';

export function timelineExportFilename(
  trackTitle: string,
  audioVersion: number,
  timelineVersion: number,
  format: TimelineFormat,
): string {
  const safeTitle = trackTitle.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'timeline';
  return `${safeTitle} - v${audioVersion} - t${timelineVersion}.${format}`;
}
