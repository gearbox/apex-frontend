# Timelines

Scope: `src/lib/queries/studioTimelines.ts`, `src/lib/studio/timeline/`, `src/lib/components/studio/timeline/`, the track audio panel entry, and the workspace timeline route. Contract: `docs/contracts/studio-contract.md` §§15–17.

## Route and version choice

The workspace page is `/app/studio/{projectId}/tracks/{trackId}/audio/{audioId}/timeline`. `studioTrackTimeline` builds this route and can add `?version=<timelineId>`. The route body is keyed by `trackId:audioId`; switching the query parameter changes the shown immutable version without resetting playback. The default is the current timeline, then the newest aligner draft, then the newest version. An unknown requested version falls back to that default and reports the fallback.

The audio panel links a timing draft to Review timing and offers Timeline in the version menu whenever `timeline_count > 0`. A current audio timeline shows Timed or Partly timed from `timeline_complete`.

## Query keys and cache ownership

Timeline keys live under the track key so removing a track clears all its timeline data:

```text
['studio', 'track', trackId, 'audio-version', audioId]
['studio', 'track', trackId, 'timelines', audioId]
['studio', 'track', trackId, 'timeline', timelineId]
```

Audio versions and timeline summaries are read through `studioTimelines.ts`. Plan and lyrics details use immutable `versionQueryOptions`. The timeline list requests the full per-audio cap of 50 and keeps summaries only; the shown timeline is fetched separately. Detail versions use `staleTime: Infinity`.

Current selection and deletion share `studioMutationKeys.trackAudio(trackId)` and `studioScopes.track(trackId)` with audio writes and Suno timing import. Cache writes merge into the current timeline list and audio caches. Once the last queued write settles, audio, timeline list, and audio version are reconciled from the server.

Audio attach, rename, delete, current selection, and Fetch timing writes refresh the track's timeline-list and audio-version cache prefixes. Deleting an audio version also drops its cached timeline summaries, audio detail, and timeline documents.

## Playback and waveform

`TimelinePlayback` owns the state for one protected `MediaAudio` element. It exposes milliseconds, duration, pause state, play, pause, toggle, and clamped seek. It claims the shared audio focus so other players pause. `timeupdate` and animation frames keep the playhead current. Space toggles playback; left and right seek five seconds, or one second with Shift, while editable controls and buttons keep their normal keyboard behavior.

The audio element is the playback state source. The controller observes `play`, `playing`, `pause`, `ended`, `emptied`, `loadedmetadata`, and `timeupdate` so native media controls and `load()` recovery update pause state, frame scheduling, and audio focus. It preserves the playhead across a recovery `load()` and restores the position when metadata is available.

Fit draws the 1024-bucket overview. Zoom levels 2×, 4×, 8× and 16× request only the visible fixed 60-second detail chunks, keyed by `libraryKeys.detailPeaks(assetRef, chunk)`. A detail response is placed from its returned `from_bucket`, including the short final chunk. `409 peaks_not_ready` uses the overview at every zoom and shows one notice. Other failed chunks draw a flat line and show a retry notice. The canvas is decorative; section and line facts are also available in the HTML lanes and lyrics list.

The waveform canvas stays viewport-sized at every zoom and draws the visible time window translated by `scrollLeft`. Loaded detail ranges replace the overview, while unfilled ranges retain it. Follow turns off on horizontal wheel or touch input, a pointer press on the scroller itself, or focused scroller keyboard input; vertical page scrolling and Ctrl/⌘+wheel zoom keep Follow on. Clicking or tapping the waveform to seek keeps Follow on. A scroll matching the playhead's recorded target keeps Follow on.

`viewport.ts` owns millisecond-to-pixel mapping and visible-window math. Section blocks, line ticks, playhead, and seek position use those helpers so the later editor can add handles to the same coordinates.

## Timeline contents and coverage

Sections render in plan order. Lyrics render in plan section order, then `line_index`, independent of the lyrics document's section order. Spans are half-open: a playhead on an edge belongs to the later line. Instrumental and untimed sections remain visible in the lyrics list. Timed lines seek on activation and the active line follows the playhead when Follow is on.

Coverage counts timed plan sections, timed lyric lines, and words marked `inferred`. The Complete or Partly timed badge always uses server `is_complete`; development builds warn when the visible counts disagree. An instrumental section needs its section span and has no lyric-line requirement.

## Current version, deletion, and exports

An aligner version stays a draft until the user chooses Use as current timeline. Stop using sends `timeline_id: null`. Current versions cannot be deleted, and parents with children must wait until the later versions are deleted. Delete uses a confirmation dialog; a missing version removes its stale row and reports that it was already deleted.

LRC and SRT are fetched only when requested. Filenames use the track title and audio/timeline version numbers after removing characters outside letters, digits, spaces, `.`, `_`, and `-`. LRC uses `text/plain`; SRT uses `application/x-subrip`. `saveTextFile` uses the share sheet when it is the platform's preferred capability and otherwise downloads a Blob. If sharing needs a fresh tap, the exporter keeps the fetched text and offers Save in a dialog without another request. Leaving the page aborts an export request; one export runs at a time, and the mobile Versions sheet closes when an export starts. The no-lyrics warning does not save an empty file. Untimed-line and inferred-word warnings retain their counts.

## Error and loading behavior

Only an audio-version or shown-timeline initial load error replaces the page content. Refetch errors for timelines, linked documents, and peaks keep visible data and offer Retry. A deleted audio version shows a gone state with a link to the track. Other timeline actions capture their page session; a late completion only reports a toast. Export requests are cancelled when the page is left.
