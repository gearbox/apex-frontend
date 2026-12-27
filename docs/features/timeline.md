# Timelines

Scope: `src/lib/queries/studioTimelines.ts`, `src/lib/studio/timeline/`, `src/lib/components/studio/timeline/`, the track audio panel entry, and the workspace timeline route. Contract: `docs/contracts/studio-contract.md` §§15–17.

## Route and version choice

The workspace page is `/projects/{projectId}/tracks/{trackId}/audio/{audioId}/timeline`. `studioTrackTimeline` builds this route and can add `?version=<timelineId>`. The route waits for the signed-in user and keys its body by user, track, and audio version. Switching the query parameter changes the shown immutable version without resetting playback. The default is the current timeline, then the newest aligner draft, then the newest version. An unknown requested version falls back to that default and reports the fallback.

The audio version menu always offers Timeline. Without a linked plan it is disabled with a hint. A current audio timeline shows Timed or Partly timed from `timeline_complete`. Fetch timing is available for eligible Suno audio with linked lyrics and an active Suno connection, whether or not this audio version already has timelines.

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

`TimelinePlayback` owns the state for one protected `MediaAudio` element. It exposes milliseconds, duration, pause state, play, pause, toggle, clamped seek, and `positionMs()`. `positionMs()` reads the media element at the call, or uses the retained playhead while the element is absent or recovering. It claims the shared audio focus so other players pause. `timeupdate` and animation frames keep the playhead current. Space toggles playback; left and right seek five seconds, or one second with Shift, while editable controls and buttons keep their normal keyboard behavior.

The audio element is the playback state source. The controller observes `play`, `playing`, `pause`, `ended`, `emptied`, `loadedmetadata`, and `timeupdate` so native media controls and `load()` recovery update pause state, frame scheduling, and audio focus. It preserves the playhead across a recovery `load()` and restores the position when metadata is available.

Fit draws the 1024-bucket overview. Zoom levels 2×, 4×, 8× and 16× request only the visible fixed 60-second detail chunks, keyed by `libraryKeys.detailPeaks(assetRef, chunk)`. A detail response is placed from its returned `from_bucket`, including the short final chunk. `409 peaks_not_ready` uses the overview at every zoom and shows one notice. Other failed chunks draw a flat line and show a retry notice. The canvas is decorative; section and line facts are also available in the HTML lanes and lyrics list.

The waveform canvas stays viewport-sized at every zoom and draws the visible time window translated by `scrollLeft`. Loaded detail ranges replace the overview, while unfilled ranges retain it. Follow turns off on horizontal wheel or touch input, a pointer press on the scroller itself, or focused scroller keyboard input; vertical page scrolling and Ctrl/⌘+wheel zoom keep Follow on. Clicking or tapping the waveform to seek keeps Follow on. A scroll matching the playhead's recorded target keeps Follow on.

`viewport.ts` owns millisecond-to-pixel mapping and visible-window math. Section blocks, line ticks, playhead, seek position, and editable boundary handles use those helpers.

## Timeline contents and coverage

Sections render in plan order. Lyrics render in plan section order, then `line_index`, independent of the lyrics document's section order. Spans are half-open: a playhead on an edge belongs to the later line. Instrumental and untimed sections remain visible in the lyrics list. Timed lines seek on activation and the active line follows the playhead when Follow is on.

Coverage counts timed plan sections, timed lyric lines, and words marked `inferred`. Outside editing, the Complete or Partly timed badge uses server `is_complete`; development builds warn when the visible counts disagree. While editing, coverage and the badge use the editor's document. An instrumental section needs its section span and has no lyric-line requirement.

## Editing and saving

Who owns what:

- `TimelinePage.svelte`: the queries, the version on screen, playback, versions and exports. It gives edit mode what it has loaded through `TimelineEditSource`.
- `TimelineEditMode`: starting, tapping along, page-level keys, saving, closing. It gets its queries, toasts and navigation injected, and renders through `TimelineEditTools`, `TimelineEditBar` and `TimelineEditDialogs`.
- `TimelineDraftOffer`: the stored draft, from the banner to Resume or Discard.
- `TimelineEditor`: the edited document, Undo and the draft record. It knows nothing about the page.

New editing features go into edit mode or the editor, not into the page.

Editing is a mode on the timeline page. Edit timing starts from the shown version, and Save creates a child version of that immutable base even if the `?version=` parameter changes during the edit. With no versions, Create timeline seeds all plan sections across the audio duration and starts a new history with no parent. The page waits for the plan and, when linked, lyrics before enabling Edit, Create, or Resume.

Components never construct or mutate section or line spans. All time changes use pure functions in `src/lib/studio/timeline/` through `TimelineEditor`; unchanged operations preserve the document reference. Drag previews are separate from committed undo steps, and a drag commits as one undo step. Undo holds up to 100 edits in the current editing session.

Keep sections joined starts on. Moving a shared boundary moves both neighboring sections; turning it off allows a gap. Boundary limits respect audio ends, neighboring timed sections, timed lines, and a 100 ms minimum section length. Dragging, nudging, and setting a boundary to the playhead stop at the limit. A typed value outside the range is rejected with the allowed range and stays in its field until it is corrected or the boundary moves in another way; Save puts the focus on it. An untimed section can start at the playhead only inside its allowed start window. The page renders from the reactive `currentMs` and reads `positionMs()` only when an action runs.

Fill gaps assigns a gap to untimed plan sections in their planned proportion when every section can receive at least one second. If that cannot fit, the preceding section stretches over the gap, or the following section starts at the beginning of the audio. It never moves lines. Untime lines removes timing only from the selected section.

Tap along fills the selected section's untimed lines in lyric order and never touches a line with word times. Each new line begins at a tap and lasts until the next one, so the next tap may shorten the previous line when it has no word times, in this session or a later one. That is what lets a section be finished in a second go. The section can't be changed while tapping. Taps work while paused. Undo last tap seeks back before the removed line so it can be heard again. T, Ctrl/⌘+Z, Ctrl/⌘+S, and Escape provide page-level controls while editing. Ctrl/⌘ shortcuts go through `shortcutLetter`, which also works on Cyrillic layouts. Save errors appear in the save bar, which stays on screen.

Save snapshots the document, parent, and make-current choice before awaiting the create request. The server response becomes the new shown version. A replay is safe. If the base was deleted, the editor asks whether to save as a separate version with no parent. The 50-version limit asks the user to close the editor, delete an older version, and resume the stored draft. Link changes disable Save. A late save can update only the draft owned by its editing session. A finished save leaves edit mode only when nothing was added meanwhile: an edit, a time being typed, or a tap session keeps it open. Leaving edit mode shows the version that was edited last.

## On-device drafts

There is one draft per user and audio version, stored by `timelineDraftStore`; at most 10 are kept per user. It holds the plan and lyrics version IDs, optional base version, section and line times, and the words Suno heard. Changes autosave on device. Closing writes the latest revision first. If the device refuses it, the page asks before leaving edit mode, and a notice stays up while there are edits it can't keep. Discard requires confirmation.

When a draft exists, its banner replaces Edit and Create. Both read the store again when pressed, so a draft from another window is offered instead of overwritten. Resume checks that the audio still uses the same plan and lyrics and validates the document against the current context. A changed link or invalid draft can only be discarded. Resume reloads its base version; if that version is gone, the draft resumes with no parent. While the base loads, the draft can still be discarded or replaced by another tab; the late result then opens nothing. The draft is cleared on sign-out.

## Current version, deletion, and exports

An aligner version stays a draft until the user chooses Use as current timeline. Stop using sends `timeline_id: null`. Current versions cannot be deleted, and parents with children must wait until the later versions are deleted. Delete uses a confirmation dialog; a missing version removes its stale row and reports that it was already deleted.

LRC and SRT are fetched only when requested. Filenames use the track title and audio/timeline version numbers after removing characters outside letters, digits, spaces, `.`, `_`, and `-`. LRC uses `text/plain`; SRT uses `application/x-subrip`. `saveTextFile` uses the share sheet when it is the platform's preferred capability and otherwise downloads a Blob. If sharing needs a fresh tap, the exporter keeps the fetched text and offers Save in a dialog without another request. Leaving the page aborts an export request; one export runs at a time, and the mobile Versions sheet closes when an export starts. The no-lyrics warning does not save an empty file. Untimed-line and inferred-word warnings retain their counts.

## Error and loading behavior

Only an audio-version or shown-timeline initial load error replaces the page content. Refetch errors for timelines, linked documents, and peaks keep visible data and offer Retry. A deleted audio version shows a gone state with a link to the track. Other timeline actions capture their page session; a late completion only reports a toast. Export requests are cancelled when the page is left.
