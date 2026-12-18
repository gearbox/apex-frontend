# Suno generation

## Lifecycle

The Generate with Suno tab snapshots the selected plan and lyrics when Add audio opens. The client submits that pair with a model and optional voice controls using an idempotency key. A successful submit is queued by the API; its background worker submits it to Suno and updates the generation and its two song versions as they stream and settle. Songs are listened to on Suno through each version's `song_url`; keeping one downloads it into the track's audio, where it plays. Keeping reuses the same per-track download flow as importing a song from the Suno library.

## Suno options

When the Generate tab opens, it prefills model, singer, and controls from the selected plan once for that plan version. A model unavailable on the user's Suno plan falls back to the remembered available model or Suno's default and is explained in the form. If the user has edited the Generate form since the previous prefill, those values remain; the form offers an explicit action to apply the newly selected plan's options. This does not change the voice choice.

Weirdness and Style influence stay visible with their plan values when the account lacks advanced controls, but are disabled and omitted from the request. Variety remains available on every plan. Controls are sent for instrumental requests too. Slider values use whole percentages in the form and are sent as their corresponding decimal values; values read from a plan or song are preserved as received.

Generation statuses move through `queued → submitted → succeeded | failed`. Songs move through `pending → streaming → complete | error`. A failed generation can still contain a song that can be kept. Dismissing a finished song removes it from the Apex generation list while leaving it in the Suno library.

## State ownership

- `sunoGenerateForm.svelte.ts` keeps the per-user, per-track form values and a retryable submit attempt. The selected model is remembered per user in local storage only when it remains available on the account.
- `sunoDownloadFlow.svelte.ts` serializes import and keep operations per user and track. It owns the immutable request snapshot, processing wait, explicit download-credit confirmation, and retry state.
- `queries/sunoGeneration.ts` owns account and generation query keys, list and detail cache merges, mutations, revision filtering, and generation polling. Submit, keep, and dismiss mutations share the track's mutation scope.
- `eventStream.ts` applies revision-guarded generation frames and refetches active generations. When the stream is down it uses the existing active-run watcher; visible tabs also refetch active work. The mounted panel polls its active generations every 15 seconds.

## Voices

- The inline `SunoVoicePicker` is shared by Generate and the artist profile. It switches between “My voices” and “Loved”, searches within that collection after a 300 ms debounce, and loads 20 voices at a time.
- Voice names are Suno user content. Apex never stores or logs them. Picker pages seed the per-id cache; an exact-id lookup checks `own` and then `loved`. Generation cards read that cache and never fetch voice names.
- The per-track form stores an `artist`, `none`, or named voice choice. `effectiveVoice` and `buildGenerationBody` are the only request logic. “Artist's voice” omits `voice_id`, a selected voice sends its id, and “No voice” sends `null` only when needed to override an artist default. Instrumental requests send neither voice nor singer gender.
- When the Suno plan does not include voices, the picker is hidden, the artist option is disabled, and “No voice” is the effective choice. A voice id outside the contract's 1–64 character pattern remains visible in lists but cannot be selected.
- An artist's default is managed immediately in the separate “Suno voice” profile section, outside the editable profile form. Set and remove patches contain only `suno_voice_id` and share the `studioScopes.artist(id)` mutation scope with profile saves.
- The section is hidden when the Suno feature is off. Disconnected and reauthorization states link to Connected services; removing an existing default stays available in every visible state.
- A missing generation voice offers “Choose a voice”. Artist-default failures also link to the artist profile. Generation cards use the cached voice name when available and otherwise keep the existing source label.
- Voice page caches expire after 60 seconds and id lookups after 10 minutes. Disconnects, connection errors, and a successful Suno return remove voice caches; successful returns also refresh the account.

## Idempotency

The request body and key are fixed before the first submit await. A network failure or server error retains that exact pair for Try again. A terminal refusal or any body change discards the retry pair, so a key is never reused with a different body. Successful `200` replays and `202` submissions merge into the first cached generation page without replacing later pages.

## Announcements

Terminal transitions discovered through SSE or an active-to-terminal REST read are deduplicated through the local Activity store. A visible track receives no toast. Other tracks receive a toast with a link to that track and generation. Activity stays useful when the track cannot be resolved, but the entry has no link in that case.

The callback marker `?suno=generate` reopens the track sheet on the generation tab. `?suno=add` continues to reopen on the Suno import tab. Both markers are captured once and removed before they can be reused by a later navigation.

## From AGENTS.md (to merge)

### Suno link

The Suno callback fragment is captured and stripped in `hooks.client.ts` before routing. `queries/sunoLink.ts` sends authorize with `credentials: 'include'`; request `generate: true` only from an Allow generating action. `studio/sunoDownloadFlow.svelte.ts` owns one import or keep per track, snapshots the request, requires explicit credit confirmation before sending `confirm_download_credit`, and never aborts an in-flight download. `queries/sunoGeneration.ts` owns account and generation queries, mutation cache merges, and revision guarded event updates. `queries/sunoVoices.ts` owns paged voice lists and exact-id lookups. Voice names are user content: they are never stored or logged, and the per-id cache is filled only by picker pages and the artist voice lookups. `buildGenerationBody` and `effectiveVoice` are the only voice request logic; “Artist's voice” omits `voice_id`. The artist default is saved by `ArtistSunoVoiceSection.svelte`, outside the profile form, through artist-scoped writes in `studioScopes.artist`. `integrations/sunoReturn.ts` handles add, generate, and fill return markers. `studio/sunoOptions.ts` owns Suno option mapping, equality, emptiness, and display formatting. Song details for import are read with `readSunoSong` as uncached, no-store user content. The song editor carries and edits plan `suno` options. The Generate tab prefills them once per plan version, preserves user edits, and sends supported controls explicitly. Generation streams use the protected content resolver's `suno-songs` collection and play through `MediaAudio`/`AudioPlayer`'s `stream` input. `TrackAudioSection.svelte` owns the per-track flows; `SunoAudioTab.svelte`, `GenerateSunoTab.svelte`, and `SunoSongsPanel.svelte` provide the source, generation, and keep surfaces. The connected-services route is `/app/studio/integrations`.
