# Suno generation

Scope: `src/lib/queries/sunoGeneration.ts`, Suno generation forms and controls, and Studio audio components.

## Lifecycle

The Generate with Suno tab snapshots the selected plan and lyrics when Add audio opens. The client
submits that pair with a model and optional voice controls using an idempotency key. A successful
submit is queued by the API; its worker submits it to Suno and updates the generation and its two song
versions as they stream and settle. Songs play on Suno through each version's `song_url`; keeping one
downloads it into the track's audio. Keeping reuses the same per-track download flow as importing a
song from the Suno library.

Generation statuses move through `queued → submitted → succeeded | failed`. Songs move through
`pending → streaming → complete | error`. A failed generation can still contain a song that can be
kept. Dismissing a finished song removes it from the Apex generation list while leaving it in the
Suno library.

## Suno options

When the Generate tab opens, it prefills model, singer, and controls from the selected plan once for
that plan version. A model unavailable on the user's Suno plan falls back to the remembered
available model or Suno's default and is explained in the form. If the user has edited the Generate
form since the previous prefill, those values remain; the form offers an explicit action to apply
the newly selected plan's options. This does not change the voice choice.

Weirdness and Style influence remain visible with their plan values when the account lacks advanced
controls, but are disabled and omitted from the request. Variety remains available on every plan.
Controls are sent for instrumental requests too. Slider values use whole percentages in the form and
are sent as corresponding decimal values; values read from a plan or song are preserved as received.

## State ownership

- `sunoGenerateForm.svelte.ts` keeps per-user, per-track form values and a retryable submit attempt.
  The selected model is remembered per user in local storage only while it remains available.
- `sunoDownloadFlow.svelte.ts` serializes import and keep operations per user and track. It owns the
  immutable request snapshot, processing wait, explicit download-credit confirmation, and retry state.
- `queries/sunoGeneration.ts` owns account and generation keys, list and detail cache merges,
  mutations, revision filtering, and generation polling. Submit, keep, and dismiss mutations share
  the track's mutation scope.
- `eventStream.ts` applies revision-guarded generation frames and refetches active generations.
  When the stream is down it uses the active-run watcher; visible tabs also refetch active work. The
  mounted panel polls active generations every 15 seconds.

## Voices

- The inline `SunoVoicePicker` is shared by Generate and the artist profile. It switches between
  “My voices” and “Loved”, searches within that collection after a 300 ms debounce, and loads 20
  voices at a time.
- Voice names are Suno user content. Apex never stores or logs them. Picker pages seed the per-id
  cache; an exact-id lookup checks `own` and then `loved`. Generation cards read that cache and never
  fetch voice names.
- The per-track form stores an `artist`, `none`, or named voice choice. `effectiveVoice` and
  `buildGenerationBody` are the only request logic. “Artist's voice” omits `voice_id`, a selected
  voice sends its id, and “No voice” sends `null` only when needed to override an artist default.
  Instrumental requests send neither voice nor singer gender.
- When the Suno plan does not include voices, the picker is hidden, the artist option is disabled,
  and “No voice” is the effective choice. A voice id outside the contract's 1–64 character pattern
  remains visible in lists but cannot be selected.
- An artist's default is managed immediately in the separate “Suno voice” profile section, outside
  the editable profile form. Set and remove patches contain only `suno_voice_id` and share the
  `studioScopes.artist(id)` mutation scope with profile saves.
- The section is hidden when the Suno feature is off. Disconnected and reauthorization states link to
  Connected services; removing an existing default stays available in every visible state.
- A missing generation voice offers “Choose a voice”. Artist-default failures also link to the
  artist profile. Generation cards use the cached voice name when available and otherwise keep the
  existing source label.
- Voice page caches expire after 60 seconds and id lookups after 10 minutes. Disconnects,
  connection errors, and a successful Suno return remove voice caches; successful returns also
  refresh the account.

Generation streams use the protected content resolver's `suno-songs` collection and play through
`MediaAudio`/`AudioPlayer`'s `stream` input. Terminal transitions from SSE or an active-to-terminal
REST read are deduplicated in Activity. A visible track receives no toast; another track receives a
toast linked to that track and generation. If the track cannot be resolved, the Activity entry has
no link.

## Idempotency

The request body and key are fixed before the first submit `await`. A network failure or server error
retains that exact pair for Try again. A terminal refusal or any body change discards the retry pair,
so a key is never reused with a different body. Successful `200` replays and `202` submissions merge
into the first cached generation page without replacing later pages.

## Tests that guard this

- `src/lib/queries/sunoGeneration.test.ts`
- `src/lib/queries/sunoVoices.test.ts`
- `src/lib/services/sunoGenerationAnnouncer.test.ts`
- `src/lib/components/studio/audio/GenerateSunoTab.test.ts`
- `src/lib/components/studio/audio/SunoVoicePicker.test.ts`
- `tests/e2e/studio/suno-generation.spec.ts`
- `tests/e2e/studio/suno-voices.spec.ts`
