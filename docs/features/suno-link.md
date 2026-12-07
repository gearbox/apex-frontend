# Suno link

Connecting starts with the app posting `return_to` to the API's Suno authorize endpoint with credentials included. The browser then navigates to Suno, Suno returns it to the API callback, and the API redirects it back to the app with an outcome fragment. The client captures and strips the fragment before the router starts; a track return can also reopen Add audio on the Suno tab.

An import snapshots its choices before sending. If Suno needs a download credit, the user must explicitly confirm before the same request is resent with credit approval. If Suno is preparing a file, the app waits for `Retry-After` and resends at most six times; a manual retry starts a new budget. Waiting can be cancelled, and leaving the track stops further waits. An in-flight import is never aborted because it may already have written a version. Imported timing is a draft and must be reviewed before it can become current.

## Fill the import from a Suno song

The import page can read one song's details from the connected Suno library and fill Style, Exclude, Lyrics, and the title. Song detail requests use `readSunoSong` directly and are never placed in the query cache; the API response is no-store because lyrics are user content. If the song has no lyrics, the import form sets Instrumental to On and explains the change. A title longer than 200 code points is left empty, and Max Mode is shown as a note but is never sent to the import endpoint. Replacing text already entered in the form requires confirmation.

The Suno options panel has three choices. Keep leaves `suno_options` out of the request so the current plan options survive. Use these sends the editable options from the panel, with an empty selection represented as `null`. Clear explicitly sends `null`. Filling a song with reported options selects Use these; filling a song without options leaves the current choice alone. Pasting text never changes the options choice.

Deployment requires the backend return-path fix, the API base URL host to match `SUNO_REDIRECT_URI`, and the app and API to be same-site so the host-only binding cookie can be set. Enable `SUNO_LINK_ENABLED` on staging and allow credentialed CORS for the authorize request.
