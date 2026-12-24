import { http, HttpResponse } from 'msw';
import type { components } from '$lib/api/types';
import { makeCursorPage } from '../factories/studio';
import { MOCK_BASE_URL as BASE } from '../config';
import { getMockStudioVersion, getMockTrackAudio, updateMockTrackAudio } from './studio';
import {
  getMockTimeline,
  listMockTimelineSummaries,
  listMockTimelines,
  removeMockTimeline,
  setMockCurrentTimeline,
} from '../fixtures/studioTimelines';

type Timeline = components['schemas']['TimelineOut'];
type LineSpan = components['schemas']['LineSpan'];
type LyricLine = components['schemas']['LyricLine'];
type LyricsVersion = components['schemas']['LyricsVersionDetail'];

function apiError(status: number, error: string, message: string) {
  return HttpResponse.json({ error, message, status_code: status }, { status });
}

function timestamp(milliseconds: number, separator: '.' | ','): string {
  const value = Math.max(0, Math.floor(milliseconds));
  const millis = value % 1000;
  const seconds = Math.floor(value / 1000) % 60;
  const minutes = Math.floor(value / 60_000) % 60;
  const hours = Math.floor(value / 3_600_000);
  return separator === ','
    ? `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')},${millis.toString().padStart(3, '0')}`
    : `${Math.floor(value / 60_000)
        .toString()
        .padStart(2, '0')}:${seconds.toString().padStart(2, '0')}.${Math.floor((millis % 1000) / 10)
        .toString()
        .padStart(2, '0')}`;
}

function renderExport(timeline: Timeline, format: 'lrc' | 'srt') {
  const audio = getMockTrackAudio(timeline.audio_version_id);
  const lyricsVersion = audio?.lyrics_version_id
    ? getMockStudioVersion(audio.lyrics_version_id)
    : undefined;
  if (!audio || lyricsVersion?.kind !== 'lyrics') {
    return {
      text: '',
      warnings: [{ code: 'no_lyrics', count: null }],
    };
  }
  const lyrics = lyricsVersion as LyricsVersion;
  const lyricsByKey = new Map<string, string>();
  for (const section of lyrics.content.sections as components['schemas']['LyricsSection'][]) {
    (section.lines as LyricLine[]).forEach((line, lineIndex) => {
      lyricsByKey.set(`${section.section_id}:${lineIndex}`, line.text);
    });
  }
  const spans = (timeline.content.lines ?? []) as LineSpan[];
  const timed = spans
    .flatMap((span) => {
      const text = lyricsByKey.get(`${span.section_id}:${span.line_index}`);
      return text === undefined ? [] : [{ span, text }];
    })
    .sort((a, b) => a.span.start_ms - b.span.start_ms);
  const warnings: components['schemas']['TimelineExportWarningOut'][] = [];
  const untimed = Math.max(0, lyricsByKey.size - timed.length);
  if (untimed > 0) warnings.push({ code: 'untimed_lines', count: untimed });
  const inferred =
    format === 'lrc'
      ? spans.reduce(
          (count, span) =>
            count +
            ((span.words ?? []) as components['schemas']['WordSpan'][]).filter(
              (word) => word.inferred,
            ).length,
          0,
        )
      : 0;
  if (inferred > 0) warnings.push({ code: 'inferred_word_timings', count: inferred });
  if (format === 'lrc') {
    return {
      text: timed
        .map(({ span, text }) => {
          const words = (span.words ?? []) as components['schemas']['WordSpan'][];
          if (words.length === 0) return `[${timestamp(span.start_ms, '.')}]${text}\n`;
          return `[${timestamp(span.start_ms, '.')}]${words
            .map((word) => `<${timestamp(word.start_ms, '.')}>${word.text.replace(/\s+/g, ' ')}`)
            .join(' ')}\n`;
        })
        .join(''),
      warnings,
    };
  }
  return {
    text: timed
      .map(
        ({ span, text }, index) =>
          `${index + 1}\n${timestamp(span.start_ms, ',')} --> ${timestamp(span.end_ms, ',')}\n${text}\n\n`,
      )
      .join(''),
    warnings,
  };
}

export const studioTimelineHandlers = [
  http.get(`${BASE}/v1/studio/audio/:audio_id`, ({ params }) => {
    const audio = getMockTrackAudio(String(params.audio_id));
    return audio
      ? HttpResponse.json(audio)
      : apiError(404, 'audio_version_not_found', 'Audio version not found.');
  }),
  http.get(`${BASE}/v1/studio/audio/:audio_id/timelines`, ({ params, request }) => {
    const audioId = String(params.audio_id);
    if (!getMockTrackAudio(audioId))
      return apiError(404, 'audio_version_not_found', 'Audio version not found.');
    const url = new URL(request.url);
    const limit = Math.max(1, Math.min(50, Number(url.searchParams.get('limit') ?? 30)));
    const summaries = listMockTimelineSummaries(audioId);
    const cursor = Number(url.searchParams.get('cursor') ?? 0);
    const items = summaries.slice(cursor, cursor + limit);
    const next = cursor + items.length < summaries.length ? String(cursor + items.length) : null;
    return HttpResponse.json(makeCursorPage(items, limit, next !== null, next));
  }),
  http.get(`${BASE}/v1/studio/timelines/:timeline_id`, ({ params }) => {
    const timeline = getMockTimeline(String(params.timeline_id));
    return timeline
      ? HttpResponse.json(timeline)
      : apiError(404, 'timeline_not_found', 'Timeline not found.');
  }),
  http.put(`${BASE}/v1/studio/audio/:audio_id/current-timeline`, async ({ params, request }) => {
    const audioId = String(params.audio_id);
    const audio = getMockTrackAudio(audioId);
    if (!audio) return apiError(404, 'audio_version_not_found', 'Audio version not found.');
    const body = (await request.json()) as components['schemas']['CurrentTimelinePut'];
    const timelineId = body.timeline_id;
    const timeline = timelineId ? getMockTimeline(timelineId) : undefined;
    if (timelineId && timeline?.audio_version_id !== audioId)
      return apiError(404, 'timeline_not_found', 'Timeline not found.');
    setMockCurrentTimeline(audioId, timelineId);
    const updated = updateMockTrackAudio(audioId, (current) => ({
      ...current,
      current_timeline_id: timelineId,
      timeline_complete: timelineId ? (timeline?.is_complete ?? false) : null,
    }));
    return updated
      ? HttpResponse.json(updated)
      : apiError(404, 'audio_version_not_found', 'Audio version not found.');
  }),
  http.delete(`${BASE}/v1/studio/timelines/:timeline_id`, ({ params }) => {
    const timeline = getMockTimeline(String(params.timeline_id));
    if (!timeline) return apiError(404, 'timeline_not_found', 'Timeline not found.');
    if (timeline.is_current)
      return apiError(409, 'timeline_is_current', 'Stop using this timeline first.');
    if (listMockTimelines(timeline.audio_version_id).some((item) => item.parent_id === timeline.id))
      return apiError(409, 'timeline_has_children', 'Delete later versions first.');
    removeMockTimeline(timeline.id);
    updateMockTrackAudio(timeline.audio_version_id, (audio) => ({
      ...audio,
      timeline_count: Math.max(0, audio.timeline_count - 1),
    }));
    return new HttpResponse(null, { status: 204 });
  }),
  http.get(`${BASE}/v1/studio/timelines/:timeline_id/exports/:format`, ({ params }) => {
    const timeline = getMockTimeline(String(params.timeline_id));
    const format = String(params.format);
    if (!timeline) return apiError(404, 'timeline_not_found', 'Timeline not found.');
    if (format !== 'lrc' && format !== 'srt')
      return apiError(404, 'not_found', 'Export format not found.');
    const rendered = renderExport(timeline, format);
    return HttpResponse.json({ timeline_id: timeline.id, format, ...rendered });
  }),
];
