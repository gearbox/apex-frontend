import type { components } from '$lib/api/types';

export type TimelineSummary = components['schemas']['TimelineSummaryOut'];

/** The list endpoint is newest first, but sort defensively before applying the default rule. */
export function defaultTimelineVersion(
  timelines: readonly TimelineSummary[],
): TimelineSummary | undefined {
  const newestFirst = [...timelines].sort((a, b) => b.version_number - a.version_number);
  return (
    newestFirst.find((timeline) => timeline.is_current) ??
    newestFirst.find((timeline) => timeline.origin === 'aligner') ??
    newestFirst[0]
  );
}
