# Suno generation

## Lifecycle

The Generate with Suno tab snapshots the selected plan and lyrics when Add audio opens. The client submits that pair with a model and optional voice controls using an idempotency key. A successful submit is queued by the API; its background worker submits it to Suno and updates the generation and its two song versions as they stream and settle. Completed songs can be played through `/v1/content/suno-songs/{id}` and kept as track audio. Keeping reuses the same per-track download flow as importing a song from the Suno library.

Generation statuses move through `queued → submitted → succeeded | failed`. Songs move through `pending → streaming → complete | error`. A failed generation can still contain a song that can be kept. Dismissing a finished song removes it from the Apex generation list while leaving it in the Suno library.

## State ownership

- `sunoGenerateForm.svelte.ts` keeps the per-user, per-track form values and a retryable submit attempt. The selected model is remembered per user in local storage only when it remains available on the account.
- `sunoDownloadFlow.svelte.ts` serializes import and keep operations per user and track. It owns the immutable request snapshot, processing wait, explicit download-credit confirmation, and retry state.
- `queries/sunoGeneration.ts` owns account and generation query keys, list and detail cache merges, mutations, revision filtering, and generation polling. Submit, keep, and dismiss mutations share the track's mutation scope.
- `eventStream.ts` applies revision-guarded generation frames and refetches active generations. When the stream is down it uses the existing active-run watcher; visible tabs also refetch active work. The mounted panel polls its active generations every 15 seconds.

## Idempotency

The request body and key are fixed before the first submit await. A network failure or server error retains that exact pair for Try again. A terminal refusal or any body change discards the retry pair, so a key is never reused with a different body. Successful `200` replays and `202` submissions merge into the first cached generation page without replacing later pages.

## Announcements

Terminal transitions discovered through SSE or an active-to-terminal REST read are deduplicated through the local Activity store. A visible track receives no toast. Other tracks receive a toast with a link to that track and generation. Activity stays useful when the track cannot be resolved, but the entry has no link in that case.

The callback marker `?suno=generate` reopens the track sheet on the generation tab. `?suno=add` continues to reopen on the Suno import tab. Both markers are captured once and removed before they can be reused by a later navigation.
