# Protected media

Scope: `src/lib/media/`, frame extraction components, `src/lib/services/contentCookie.ts`, and frame routes. Contract: `docs/contracts/video-frame-extraction-fe-contract.md`.

Generated outputs and user uploads are served by the backend content proxy at stable URLs:

```
/v1/content/outputs/{id}
/v1/content/uploads/{id}
```

The browser authenticates these reads with the HttpOnly `apex_content` cookie
(`Path=/v1/content`). The access token never goes on a `/v1/content/...` GET. It is only used for
JSON API calls and `POST /v1/auth/content-cookie`, which re-mints the cookie.

## Trust boundary: `parseProtectedContentUrl`

`src/lib/media/protectedContent.ts` holds the only validator for `MediaObject` URLs.
`toMediaSrc()`, `imgAttrs()`, `mediaFallbackSrc()`, `posterSrc()` and every byte fetcher go through
it.

Accepted:

- A root-relative `/v1/content/{outputs|uploads}/{id}` path, where `{id}` is one segment starting
  with an alphanumeric and containing only `[A-Za-z0-9._-]`.
- The same path as a canonical absolute URL on the configured API origin (`VITE_API_BASE_URL`).

Rejected: foreign origins, protocol-relative URLs, backslashes, credentials in the URL, query
strings, fragments, whitespace, percent-encoding, dot segments, non-canonical spellings, and every
other API path.

A rejected URL resolves to `null`, and no request is made for it. `MediaImage` renders the
unavailable placeholder, `MediaVideo` renders with no `src`, and save and progressive fetchers fail
before calling `fetch`. No current `MediaObject` consumer needs external or public URLs; a future
consumer gets its own resolver and keeps `toMediaSrc` strict.

## Byte fetches

Scripted reads of protected bytes call `fetchProtectedContent()` for the progressive original
upgrade (`fetchOriginalBytes`) and save/share (`fetchOriginalBlob`). It sends
`credentials: 'include'` with no `Authorization` header. `X-Product-Id` is added only in dev builds;
the cache mode defaults to `no-store`.

## Recovery

| Owner | Trigger | Behaviour |
| --- | --- | --- |
| `contentCookieService` | Timer (75% of lifetime), `visibilitychange`, `pageshow` | Proactive keep-alive with bounded backoff; advances `contentCredentialsRevision` after recovery. |
| `recoverContentAccess()` | A consumer's actual content failure | One shot: re-mint, and `silentRefresh()` only after an explicit `unauthorized` re-mint. Never loops or schedules. |
| `silentRefresh()` | Rung 2 only | Broad auth recovery. Ends the session on a definitive failure. |

What `recoverContentAccess()` does with each outcome:

- **Revoked session:** a session already known to be revoked (`token_reuse_detected` or
  `account_inactive`) makes no requests.
- **No escalation:** transient, rate-limited, stale, and aborted outcomes never lead to a refresh.
- **Session change:** if the auth epoch changes while recovery is running (logout or account switch),
  it reports `stale` and cannot affect the new session.

How each consumer uses it:

- **`MediaImage`:** at most one recovery cycle per URL, then reloads the exact same `src`/`srcset`
  without cache-busting. If recovery finishes after the component changes URL, its result is ignored.
  Object-URL overrides skip recovery.
- **`MediaVideo`:** at most one recovery per URL, only for `MEDIA_ERR_NETWORK` or
  `MEDIA_ERR_SRC_NOT_SUPPORTED`. Decode and aborted errors never reach auth. A background revision
  bump reloads only elements that errored or are idle with no data; it never reloads healthy playback
  or an element already refetching.
- **Byte fetchers:** a 401 triggers one recovery, then one retry of the same URL.

## Caching and session isolation

- The service worker has no Workbox route for `/v1/content/...`, so private media never lands in
  script-readable Cache Storage.
- The backend controls the browser HTTP cache with `Cache-Control: private`. Logout and similar
  endpoints clear it with `Clear-Site-Data`.
- Scripted reads keep bytes only in memory; object URLs are revoked when their owner tears down.

## Deployment topology

Production is same-site: the app is served from `https://vex.pics` and the API from
`https://api.vex.pics`. The `apex_content` cookie is therefore first-party on every content request.
Local dev (`localhost:5173` → `localhost:8000`) is also same-site.

Random Cloudflare `*.workers.dev` / `*.pages.dev` branch previews are cross-site relative to
`api.vex.pics`. Browsers may block third-party cookies there, and backend CORS or product-origin
policy may reject them. Content-cookie failures on those previews tell you nothing about production.
Do not relax cookie or CORS policy to make them work. Validate this on production topology or a
same-site staging pair.

## Client video frame extraction

`FrameExtractionSession` owns one native `<video crossorigin="use-credentials">` with a validated
stable content URL, a bounded preview canvas, and a reusable full-resolution canvas per modal. Set
`crossOrigin` before `src`; native HTTP Range loading avoids whole-video JS buffering. Automatic
previews, scrubbing, and full-resolution captures share that decoder. Only image cards receive
ephemeral blob URLs, revoked on removal or disposal.

Frames are captured locally and uploaded sequentially with `source_asset_ref` and the actual decoded
`source_timestamp_ms`, bounded by `MediaOriginal.duration_ms`. A null duration makes extraction
unavailable, and completed timestamps are retained across batch retries. Native decode support is
required; unsupported videos can open the existing feedback dialog with their asset attached. There
is no server extraction fallback. Android standalone PWA remains the open pre-launch acceptance gate.

Backend `Vary: Origin` on every content response separates ordinary no-cors playback from
credentialed CORS extraction in the HTTP cache. Library playback remains no-cors. Without this
header, watching a video first can cache a response that fails the extractor's CORS check. Both
playback and extraction share `mediaErrorRecovery.ts`: ambiguous native errors receive a cookie-only
one-byte probe; only a proven 401 triggers recovery and one same-URL retry.

## Tests that guard this

- `src/lib/media/protectedContent.test.ts`
- `src/lib/media/protectedMediaInvariant.test.ts`
- `src/lib/components/frames/FrameExtractModal.test.ts`
- `tests/e2e/frames/frame-extraction.spec.ts`
- `tests/e2e/pwa/frame-extraction.spec.ts`
