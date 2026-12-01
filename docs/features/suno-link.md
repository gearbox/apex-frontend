# Suno link

Connecting starts with the app posting `return_to` to the API's Suno authorize endpoint with credentials included. The browser then navigates to Suno, Suno returns it to the API callback, and the API redirects it back to the app with an outcome fragment. The client captures and strips the fragment before the router starts; a track return can also reopen Add audio on the Suno tab.

An import snapshots its choices before sending. If Suno needs a download credit, the user must explicitly confirm before the same request is resent with credit approval. If Suno is preparing a file, the app waits for `Retry-After` and resends at most six times; a manual retry starts a new budget. Waiting can be cancelled, and leaving the track stops further waits. An in-flight import is never aborted because it may already have written a version. Imported timing is a draft and must be reviewed before it can become current.

Deployment requires the backend return-path fix, the API base URL host to match `SUNO_REDIRECT_URI`, and the app and API to be same-site so the host-only binding cookie can be set. Enable `SUNO_LINK_ENABLED` on staging and allow credentialed CORS for the authorize request.
