import type { components } from '$lib/api/types';

export type Timeline = components['schemas']['TimelineOut'];
type TimelineSummary = components['schemas']['TimelineSummaryOut'];

let timelines = new Map<string, Timeline[]>();

export function addMockTimeline(timeline: Timeline): void {
  const current = timelines.get(timeline.audio_version_id) ?? [];
  const index = current.findIndex((item) => item.id === timeline.id);
  if (index >= 0) current[index] = timeline;
  else current.push(timeline);
  timelines.set(timeline.audio_version_id, current);
}

export function getMockTimeline(id: string): Timeline | undefined {
  return [...timelines.values()].flat().find((timeline) => timeline.id === id);
}

export function listMockTimelines(audioId: string): Timeline[] {
  return [...(timelines.get(audioId) ?? [])].sort((a, b) => b.version_number - a.version_number);
}

export function listMockTimelineSummaries(audioId: string): TimelineSummary[] {
  return listMockTimelines(audioId).map(({ content: _content, ...timeline }) => timeline);
}

export function setMockCurrentTimeline(audioId: string, timelineId: string | null): void {
  timelines.set(
    audioId,
    listMockTimelines(audioId).map((timeline) => ({
      ...timeline,
      is_current: timeline.id === timelineId,
    })),
  );
}

export function removeMockTimeline(id: string): Timeline | undefined {
  const timeline = getMockTimeline(id);
  if (!timeline) return undefined;
  timelines.set(
    timeline.audio_version_id,
    listMockTimelines(timeline.audio_version_id).filter((item) => item.id !== id),
  );
  return timeline;
}

export function resetMockTimelines(): void {
  timelines = new Map();
}
