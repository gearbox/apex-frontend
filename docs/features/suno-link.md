# Suno link

Scope: `src/lib/queries/sunoLink.ts`, Suno integrations and imports, Suno cover controls. Contract: `docs/contracts/studio-contract.md` § Use Suno's cover.

## Connection and return

Connecting posts `return_to` to the API's Suno authorize endpoint with credentials included. The
browser navigates to Suno; Suno returns to the API callback, which redirects to the app with an
outcome fragment. The client captures and strips the fragment before the router starts. A track
return can reopen Add audio on the Suno tab. The callback fragment is captured and stripped in
`hooks.client.ts` before routing. `queries/sunoLink.ts` requests `generate: true` only from an Allow
generating action. Return markers `?suno=add` and `?suno=generate` are captured once and removed
before later navigation can reuse them.

## Import and fill

An import snapshots its choices before sending. If Suno needs a download credit, the user must
explicitly confirm before the same request is resent with credit approval. If Suno is preparing a
file, the app waits for `Retry-After` and resends at most six times; a manual retry starts a new
budget. Waiting can be cancelled, and leaving the track stops further waits. An in-flight import is
never aborted because it may already have written a version. Imported timing is a draft and must be
reviewed before it can become current.

The import page can read one song's details from the connected Suno library and fill Style, Exclude,
Lyrics, and title. `readSunoSong` requests are uncached and no-store because lyrics are user content.
If the song has no lyrics, the import form sets Instrumental to On and explains the change. A title
longer than 200 code points is left empty. Max Mode is shown as a note and never sent to the import
endpoint. Replacing text already entered in the form requires confirmation.

The options panel has three choices. Keep leaves `suno_options` out of the request so current plan
options survive. Use these sends editable options; an empty selection is `null`. Clear explicitly
sends `null`. Filling a song with reported options selects Use these; filling a song without options
leaves the current choice alone. Pasting text never changes the options choice.

`integrations/sunoReturn.ts` handles add, generate, and fill return markers. The connected-services
route is `/app/studio/integrations`.

## Suno cover imports

The Artwork sheet offers cover import for Suno audio versions on the current track, ordered current
first and then newest first. A cover import fetches a new image into the user's Library before
setting it as track artwork. Each request stores a new upload with no de-duplication, and cover
imports count toward `SUNO_IMPORTS_PER_USER_PER_HOUR` alongside song imports.
The artwork sheet's library tab uses the shared `LibraryImageSource` component.

The audio version must belong to the caller and come from Suno. If it has no cover, the API returns
`422 suno_cover_unavailable`. If artwork validation returns `422 artwork_not_eligible`, the uploaded
image remains in the Library and `detail.asset` lets the client offer cropping. The general
`asset_not_eligible` response also leaves the image in the Library. `audio_version_not_found`,
`audio_not_from_suno`, and the cover-specific error mapper distinguish changed or unavailable
versions from artwork errors. See the contract section named above for the complete error response
set.

## Deployment

Deployment requires the backend return-path fix, the API base URL host to match `SUNO_REDIRECT_URI`,
and the app and API to be same-site so the host-only binding cookie can be set. Enable
`SUNO_LINK_ENABLED` on staging and allow credentialed CORS for the authorize request.

## Tests that guard this

- `src/lib/queries/sunoLink.test.ts`
- `src/lib/api/oauth.test.ts`
- `src/lib/studio/sunoCover.test.ts`
- `src/lib/components/studio/kit/SunoCoverPanel.test.ts`
- `tests/e2e/studio/suno-link.spec.ts`
- `tests/e2e/studio/suno-import-fill.spec.ts`
