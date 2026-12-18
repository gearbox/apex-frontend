# CLAUDE.md — Apex Frontend

## Project Overview

This is **apex-frontend** — the Progressive Web App for the Apex AI content generation platform. It's a SvelteKit-based SPA that talks to the Apex REST API (a separate repository: `gearbox/apex`).

The app lets users generate AI images/videos, browse their gallery, manage tokens, and purchase credits. It targets both mobile (primary) and desktop.

---

## Tech Stack

| Layer           | Choice                                     | Notes                                            |
| --------------- | ------------------------------------------ | ------------------------------------------------ |
| Framework       | SvelteKit 2.x                              | Static adapter (`@sveltejs/adapter-static`)      |
| Language        | TypeScript                                 | Strict mode, no `any`                            |
| Styling         | Tailwind CSS 4.x                           | Utility-first, theme via CSS variables           |
| State           | Svelte stores + `@tanstack/svelte-query`   | Server-state cache with auto revalidation        |
| API Client      | `openapi-fetch`                            | Type-safe, generated from backend OpenAPI schema |
| PWA             | `@vite-pwa/sveltekit`                      | Service worker, manifest, offline caching        |
| Icons           | `@lucide/svelte`                           | Tree-shakeable SVG icons                         |
| Package Manager | pnpm                                       | Lockfile committed                               |
| Linting         | ESLint + Prettier + `eslint-plugin-svelte` | Enforced in CI                                   |
| Hosting         | Cloudflare Pages                           | Pure static, no server functions needed          |

---

## Project Structure

```
src/
├── lib/
│   ├── api/
│   │   ├── client.ts              # openapi-fetch instance + auth interceptor
│   │   ├── auth.ts                # JWT token management, refresh rotation
│   │   ├── feedback.ts            # Feedback submission and admin API wrappers
│   │   ├── oauth.ts               # Google OAuth navigation URL + generated request/response aliases
│   │   ├── oauthFragment.ts       # Callback fragment parser (never logs opaque values)
│   │   ├── oauthPendingSignup.ts  # Tab-scoped, short-lived OAuth signup handoff
│   │   ├── upload.ts              # uploadMedia() — multipart upload wrapper (raw fetch, static auth)
│   │   ├── user.ts                # fetchUserStats, changePassword, logoutAllDevices, deleteAccount
│   │   ├── billing.ts             # topUpStripe, topUpNowPayments — billing mutation wrappers
│   │   ├── legal.ts               # Versioned legal documents and acceptance API wrappers
│   │   ├── legalRequired.ts       # Final-response 428 legal re-acceptance detector
│   │   ├── types.ts               # Generated from backend OpenAPI schema
│   │   └── schema.json            # Exported OpenAPI schema (source of truth)
│   ├── integrations/              # sunoReturn.ts (pre-router capture), sunoErrors.ts (mapped copy)
│   ├── product/                  # Runtime product profiles and build identity
│   ├── navigation/               # Shared navigation destination registry
│   ├── stores/
│   │   ├── auth.ts                # Auth state: user, tokens, isAuthenticated
│   │   ├── feedbackDialog.svelte.ts # Shared in-product feedback dialog state
│   │   ├── theme.ts               # Theme + mode persistence (localStorage)
│   │   ├── legal.ts               # Current legal set + blocking re-acceptance state
│   │   └── ui.ts                  # Sidebar collapsed state, mobile nav
│   ├── components/
│   │   ├── admin/
│   │   │   ├── AdminFeedbackTab.svelte         # Filterable feedback report list
│   │   │   └── AdminFeedbackDetailModal.svelte # Admin report detail, notes, and status actions
│   │   ├── auth/
│   │   │   ├── OAuthProviderButtons.svelte # Product-gated Google sign-in button
│   │   │   └── OAuthErrorPanel.svelte      # Contract-mapped OAuth error actions
│   │   ├── layout/
│   │   │   ├── AppShell.svelte       # Root layout: sidebar (desktop) / tabs (mobile)
│   │   │   ├── DesktopSidebar.svelte # Collapsible sidebar
│   │   │   ├── MobileBottomTabs.svelte
│   │   │   ├── MobileMoreSheet.svelte
│   │   │   ├── TopBar.svelte
│   │   │   └── BalancePill.svelte    # Token balance → links to /app/billing
│   │   ├── legal/
│   │   │   ├── LegalMarkdown.svelte         # Sanitized API markdown renderer
│   │   │   ├── LegalDocumentView.svelte     # Public current/exact-version document view
│   │   │   ├── LegalAcceptanceFields.svelte # Shared signup/re-acceptance checkboxes
│   │   │   └── LegalReacceptanceModal.svelte # Blocking stale-token re-acceptance flow
│   │   ├── create/
│   │   │   ├── ModelSelector.svelte
│   │   │   ├── PromptInput.svelte
│   │   │   ├── ParamsPanel.svelte
│   │   │   ├── SourceMediaInput.svelte # Drag-drop source-media upload + library trigger
│   │   │   ├── MediaPickerModal.svelte # Library picker: bottom sheet (mobile) / modal (desktop)
│   │   │   ├── GenerateButton.svelte # Inline (desktop) or sticky bar (mobile)
│   │   │   ├── ResultsPanel.svelte
│   │   │   └── CostPreview.svelte
│   │   ├── gallery/
│   │   │   ├── GalleryGrid.svelte    # 2-col mobile, auto-fill desktop; keyed by job_id
│   │   │   ├── GalleryCard.svelte    # GalleryGridItem; cover_url, badge, output_count
│   │   │   ├── GalleryFilters.svelte # GalleryMediaFilter: all/image/video (server-side)
│   │   │   ├── Lightbox.svelte       # GalleryGroupDetail; lineage, aspect_ratio, content proxy
│   │   │   └── InfiniteScrollSentinel.svelte
│   │   ├── shared/
│   │   │   ├── ConfirmDialog.svelte      # Focus-managed native confirmation dialog
│   │   │   ├── ConfirmDeleteModal.svelte # Reusable danger confirmation dialog (z-index 200)
│   │   │   ├── SwipeToDelete.svelte      # Mobile swipe-left gesture wrapper (touch events only)
│   │   │   ├── ContextMenu.svelte        # Desktop right-click context menu (z-index 100)
│   │   │   ├── CursorPagination.svelte
│   │   │   ├── StatusBadge.svelte
│   │   │   └── ToggleSwitch.svelte
│   │   ├── billing/
│   │   │   ├── BalanceCard.svelte
│   │   │   ├── TopUpPanel.svelte          # Tiered top-up: preset cards, free amount, provider checkout
│   │   │   ├── TransactionList.svelte
│   │   │   └── CostReference.svelte
│   │   ├── feedback/
│   │   │   └── FeedbackDialog.svelte # Global/contextual in-product feedback form
│   │   └── profile/
│   │       ├── ThemeSelector.svelte       # Slate / Frost card picker
│   │       ├── ModeSelector.svelte        # Light / Dark / System toggle
│   │       ├── ProfileFields.svelte
│   │       ├── UserStats.svelte           # Usage stats grid (GET /v1/users/me/stats)
│   │       ├── ChangePasswordModal.svelte # Modal: current + new + confirm password
│   │       ├── LogoutAllModal.svelte      # Modal: confirm sign-out all devices
│   │       └── DeleteAccountModal.svelte  # Modal: type DELETE to confirm account deletion
│   │   ├── media/
│   │   │   └── AudioPlayer.svelte          # Shared waveform and compact audio player
│   │   └── studio/
│   │       ├── audio/                       # Track audio panel, add sheet, and upload source
│   │       │   # SunoVoicePicker is shared by Generate and ArtistSunoVoiceSection
│   │       │   # TrackAudioSection.svelte owns per-track import, generation and keep flows
│   │       └── ArtistSunoVoiceSection.svelte # Artist's separate Suno default voice setting
│   ├── media/
│   │   ├── MediaAudio.svelte               # Native audio with protected-content recovery
│   │   ├── nativeMediaRecovery.svelte.ts   # Shared native video/audio credential recovery
│   │   ├── audioFocus.ts                   # One active audio player at a time
│   │   └── peaks.ts                        # Audio waveform query and downsampling
│   ├── queries/
│   │   ├── gallery.ts                # galleryKeys, galleryListInfiniteQueryOptions, galleryDetailQueryOptions, deleteContentMutationOptions
│   │   ├── storage.ts                # storageKeys, uploadsInfiniteQueryOptions
│   │   ├── admin.ts                  # Query key factory + query options for admin endpoints
│   │   ├── feedback.ts               # Feedback list/detail queries and mutations
│   │   ├── user.ts                   # userKeys, userStatsQueryOptions, changePassword/logoutAll/deleteAccount mutation options
│   │   ├── legal.ts                  # Immutable version/current-alias legal query options
│   │   ├── studioTrackAudio.ts        # Track audio versions and scoped mutations
│   │   ├── sunoLink.ts                # Suno connection, songs, import, and timing queries
│   │   ├── sunoVoices.ts              # Suno voice pages, id lookups, and cache policy
│   │   └── sunoGeneration.ts          # Account, generation, keep, dismiss, event-cache queries
│   ├── studio/
│   │   ├── addAudioFlow.svelte.ts    # Page-owned upload/attach/current orchestration
│   │   └── sunoDownloadFlow.svelte.ts # Per-user and track import/keep/credit/retry state
│   ├── legal/
│   │   ├── exactDocuments.svelte.ts  # createExactDocuments(): exact-version prefetch gate for acceptance forms
│   │   └── signupLegalForm.svelte.ts # Shared legal acceptance gate for password/OAuth signup
│   ├── themes/
│   │   └── index.ts                  # Theme definitions + types
│   └── utils/
│       ├── breakpoints.ts            # Reactive viewport width store
│       ├── format.ts                 # Number formatting, relative time
│       ├── routes.ts                 # ROUTES constants + legalDocumentHref(type, version?)
│       ├── constants.ts              # API base URL, storage keys
│       ├── idempotency.ts            # generateIdempotencyKey() for mutation endpoints
│       ├── feedback.ts               # Feedback validation, code points, safe asset URLs, labels and badge colours
│       └── returnPath.ts             # Same-origin redirect validation for auth/OAuth
├── routes/
│   ├── +layout.svelte                # Root: fonts, theme CSS vars, QueryClient
│   ├── +layout.ts                    # SSG prerender config
│   ├── +page.svelte                  # Landing / redirect to /app/create
│   ├── (auth)/
│   │   ├── login/+page.svelte
│   │   ├── register/+page.svelte
│   │   ├── auth/callback/+page.svelte # Fragment-only OAuth dispatcher
│   │   ├── auth/signup/+page.svelte   # Reload-safe OAuth legal signup form
│   │   ├── forgot-password/+page.svelte
│   │   └── verify-email/+page.svelte
│   ├── (legal)/
│   │   ├── terms/+page.svelte        # Public current/exact-version Terms page
│   │   ├── privacy/+page.svelte      # Public current/exact-version Privacy page
│   │   └── consent/+page.svelte      # Public sensitive-data consent page (versioned "Read" links only; not in nav)
│   └── (app)/
│       ├── +layout.svelte            # Session lifecycle and overlays
│       └── (shell)/
│           ├── +layout.svelte        # AppShell
│           └── app/
│               ├── admin/+page.svelte
│               ├── billing/+page.svelte
│               ├── billing/buy/+page.svelte
│               ├── create/+page.svelte
│               ├── jobs/+page.svelte
│               ├── jobs/[id]/+page.svelte
│               ├── library/+page.svelte
│               ├── profile/+page.svelte
│               └── sessions/+page.svelte
├── static/
│   ├── favicon.svg
│   ├── google-g.svg                 # Local Google sign-in mark
│   ├── apple-touch-icon.png          # 180×180
│   ├── icon-192.png
│   └── icon-512.png
├── svelte.config.js
├── vite.config.ts
├── tailwind.config.ts
├── tsconfig.json
└── package.json
```

---

## Architecture Principles

### Audio

Only one audio player owns playback at a time. Full players fetch waveform peaks only where a waveform is drawn; compact list rows use `preload="none"` and never request peaks. `MediaAudio` and `MediaVideo` share the native protected-content recovery controller. Library assets held by a studio track show their in-use pin and never show an expiry. Any studio write that creates or releases an asset hold calls `invalidateLibraryAssetMetadata`.

### Suno link

The Suno callback fragment is captured and stripped in `hooks.client.ts` before routing. `queries/sunoLink.ts` sends authorize with `credentials: 'include'`; request `generate: true` only from an Allow generating action. `studio/sunoDownloadFlow.svelte.ts` owns one import or keep per track, snapshots the request, requires explicit credit confirmation before sending `confirm_download_credit`, and never aborts an in-flight download. `queries/sunoGeneration.ts` owns account and generation queries, mutation cache merges, and revision guarded event updates. `queries/sunoVoices.ts` owns paged voice lists and exact-id lookups. Voice names are user content: they are never stored or logged, and the per-id cache is filled only by picker pages and the artist voice lookups. `buildGenerationBody` and `effectiveVoice` are the only voice request logic; “Artist's voice” omits `voice_id`. The artist default is saved by `ArtistSunoVoiceSection.svelte`, outside the profile form, through artist-scoped writes in `studioScopes.artist`. `integrations/sunoReturn.ts` handles add, generate, and fill return markers. `studio/sunoOptions.ts` owns Suno option mapping, equality, emptiness, and display formatting. Song details for import are read with `readSunoSong` as uncached, no-store user content. The song editor carries and edits plan `suno` options. The Generate tab prefills them once per plan version, preserves user edits, and sends supported controls explicitly. Generation streams use the protected content resolver's `suno-songs` collection and play through `MediaAudio`/`AudioPlayer`'s `stream` input. `TrackAudioSection.svelte` owns the per-track flows; `SunoAudioTab.svelte`, `GenerateSunoTab.svelte`, and `SunoSongsPanel.svelte` provide the source, generation, and keep surfaces. The connected-services route is `/app/studio/integrations`.

### Layered Frontend Architecture

```
Routes (Pages)  →  Components (UI)  →  Stores (State)  →  API Client (Network)
      ↓                  ↓                   ↓                    ↓
  SvelteKit         Svelte 5          Writable/Derived       openapi-fetch
  routing           components         + TanStack Query       typed client
```

- **Routes** — page-level composition, data loading, guards
- **Components** — reusable UI, no direct API calls (receive data via props or stores)
- **Stores** — auth state, theme, UI state; server data via TanStack Query
- **API Client** — single `openapi-fetch` instance with auth interceptor

### Key Conventions

1. **TypeScript strict** — no `any`, no `@ts-ignore` without justification
2. **Components are single-file `.svelte`** — no separate CSS/JS files
3. **No barrel exports** — import directly from component/module files
4. **Tailwind only** — no inline styles, no CSS modules; theme via CSS custom properties
5. **Reactive stores for cross-component state** — auth, theme, UI; component-local state uses `$state`
6. **TanStack Query for server state** — no manual fetch+useState patterns for API data
7. **Mobile-first** — all CSS starts with mobile, `md:` breakpoint for desktop

---

## Theme System

### Two Named Themes × Light/Dark Variants

| Theme     | Light accent       | Dark accent        | Vibe             |
| --------- | ------------------ | ------------------ | ---------------- |
| **Slate** | `#b45309` (amber)  | `#d97706` (amber)  | Warm earth tones |
| **Frost** | `#6366f1` (indigo) | `#818cf8` (indigo) | Cool blue tones  |

Each theme defines 14 color tokens: `bg`, `surface`, `surfaceHover`, `border`, `borderActive`, `text`, `textMuted`, `textDim`, `accent`, `accentDim`, `accentGlow`, `success`, `warning`, `danger`.

### Storage

Persisted in `localStorage` key `apex-theme-prefs`:

```json
{ "theme": "slate", "mode": "dark" }
```

### Application

Colors are applied as CSS custom properties on `<body>`. Tailwind references them via `theme.extend.colors`. Transitions on `background-color` and `color` (0.35s) for smooth theme switching.

### Mode Resolution

- `"light"` → use `themes[name].light`
- `"dark"` → use `themes[name].dark`
- `"system"` → check `window.matchMedia('(prefers-color-scheme: dark)')`, listen for changes

---

## Responsive Layout

### Breakpoints

| Width     | Layout                                             |
| --------- | -------------------------------------------------- |
| `< 768px` | Mobile: bottom tab bar + full-width content        |
| `≥ 768px` | Desktop: collapsible sidebar + side-by-side panels |

Retina devices report CSS logical pixels (iPhone 15 Pro = 393px → hits mobile layout).

### Mobile Navigation

**Bottom tab bar** — 3 items (extensible `TAB_ITEMS` array):

- Create, Gallery, More

**"More" bottom sheet** — secondary items (extensible `MORE_ITEMS` array):

- Billing & Tokens, Job History, Profile & Settings

Includes `env(safe-area-inset-bottom)` for iPhone home indicator.

### Desktop Sidebar

Collapsible: 220px expanded ↔ 60px icon-only. All nav items visible. Collapse state in `localStorage`.

### Create Page

- **Mobile:** Single-column scroll. Sticky bottom bar with Generate button + cost preview.
- **Desktop:** Side-by-side: left panel (400px) with controls, right panel with results.

---

## Authentication

### Flow

1. User logs in → backend returns `{ access_token, refresh_token, expires_in, expires_at }`
2. Access token stored **in memory only** (Svelte store)
3. Refresh token stored in `localStorage`
4. `openapi-fetch` interceptor adds `Authorization: Bearer <token>` to all requests
5. On 401: attempt silent refresh with stored refresh token
6. If refresh fails: clear state, redirect to `/login?redirect=<current_path>`
7. Backend implements **refresh token rotation with family tracking** — reusing a revoked token kills all tokens in the family (theft detection)

### Auth Guard

`(app)/+layout.svelte` checks auth on mount:

1. Has access token? → proceed
2. Has refresh token in localStorage? → attempt silent refresh
3. Neither? → redirect to `/login`
4. Show skeleton while checking

### OAuth sign-in

Google sign-in has two auth-group routes. `/auth/callback` synchronously captures the API's
fragment, strips it with SvelteKit `replaceState()` before any request, and then either redeems a
login code or stores a pending signup. `/auth/signup` reads that pending record from
`sessionStorage` (`apex:oauth:pending-signup`), so reloading while reading legal text is safe.
Opaque codes and tickets are never logged or put in URLs after dispatch.

Both token-producing OAuth endpoints reuse `completeFreshAuth()` in `src/lib/api/auth.ts`; this
keeps auth transitions, profiles, app-state reset, and credentialed requests identical to password
login. The backend's semantics and callback grammar are authoritative in
`gearbox/apex/docs/contracts/oauth-contract.md`.

---

## API Schema Sync

The backend API contract is captured in `src/lib/api/schema.json` (OpenAPI 3.x). TypeScript types are generated from it.

### Update Workflow

When the backend API changes:

```bash
# 1. Export fresh schema from running backend
curl http://localhost:8000/docs/openapi.json > src/lib/api/schema.json

# 2. Regenerate TypeScript types
pnpm gen:api                 # also emits generated enum-value arrays

# 3. Verify — any breaking changes will surface as TS errors
pnpm check
```

The `docs/BACKEND_API_REFERENCE.md` document in this project's Claude Project knowledge provides a stable reference for the full API surface, enums, and auth model.

---

### Content Proxy URLs

All gallery image/video URLs are `/v1/content/...` paths (auth-gated, `Cache-Control: immutable`). No more expiring presigned URLs in the gallery context.

- `staleTime: 5 * 60 * 1000` for list queries (5 min)
- `staleTime: 10 * 60 * 1000` for detail queries (10 min) — see `GALLERY_CONTENT_STALE_MS`

### Filtering

Server-side `media_type` query param replaces client-side filtering. `GalleryMediaFilter` type in `GalleryFilters.svelte`: `'all' | 'image' | 'video'`.

### Pagination

Cursor-based: `{ items, limit, has_more, next_cursor }` — no `total` field.

### Query Layer

`src/lib/queries/gallery.ts` exports `galleryKeys`, `galleryListInfiniteQueryOptions(params)`, and `galleryDetailQueryOptions(jobId)`.

---

## Re-Generate Workflow

Users can re-use a generated image as the source for a new I2I generation via two entry points:

### Lightbox — Re-Generate Button

The Lightbox metadata panel has a single accent-styled **Re-Generate** button (replaces the old separate Remix + Re-generate pair). Clicking it calls `handleRemix`, which:

- **Image outputs**: calls `generationStore.prefill(...)` with the original prompt, model, aspect ratio, and negative prompt in `i2i` mode, then calls `generationStore.setSourceOutputId(output.id, output.url)` _after_ prefill (prefill would otherwise reset image source fields). Navigates to `/app/create` with the image pre-loaded in I2I mode.
- **Video outputs**: falls back to `handleRegenerate` — copies prompt + model only and navigates to `/app/create` in T2I mode.

The button is always visible regardless of output type.

### ResultsPanel — "Use as I2I input" Hover Action

Each image output thumbnail in the ResultsPanel has a third hover action button (Repeat2 icon) that:

1. Calls `generationStore.setMode('i2i')`
2. Calls `generationStore.setSourceOutputId(output.id, output.url)`

The user stays on the Create page; the mode switches to I2I and the image appears in the upload zone.

### SourceMediaInput — External Source Sync

`SourceMediaInput.svelte` renders canonical `$generationStore.sourceMedia` directly. Source-prefill actions resolve a capable model before writing this ordered draft state.

---

## Content Deletion

Users can permanently delete individual outputs from the Gallery and uploaded images from the Image Picker.

### Backend Endpoint

```
DELETE /v1/content/{content_id}

Path:     content_id (UUID) — generation output ID or upload ID
Response: 204 No Content
Errors:   404 not_found
Note:     Checks generation_outputs first, then user_images.
          Lineage references (source_output_id, input_image_id) SET NULL automatically.
```

TypeScript operation: `V1ContentContentIdDeleteContent`

### Unified Mutation

A single `deleteContentMutationOptions(queryClient)` in `src/lib/queries/gallery.ts` handles both output and upload deletion. On success it invalidates `galleryKeys.all`, `storageKeys.all`, `['jobs']`, and `['user']` query keys.

### UX Entry Points

| Surface                      | Interaction                                            | Scope                                                            |
| ---------------------------- | ------------------------------------------------------ | ---------------------------------------------------------------- |
| **Gallery Card** (mobile)    | Swipe left → red "Delete" action                       | Single-output jobs: confirm dialog; multi-output: opens Lightbox |
| **Gallery Card** (desktop)   | Right-click context menu                               | Same as above                                                    |
| **Lightbox** metadata panel  | Trash icon button next to Re-Generate                  | Deletes currently viewed output                                  |
| **Image Picker** uploads tab | Hover trash icon (desktop) / long-press 500ms (mobile) | Deletes the upload                                               |

### Shared Components

- **`ConfirmDeleteModal`** — scoped CSS, no Tailwind, z-index 200. Does NOT own the mutation; calls `onconfirm`/`oncancel`. Does NOT lock body scroll.
- **`SwipeToDelete`** — mobile-only (`< 768px`). Uses touch events (not pointer events). Module-level `activeSwipeId` singleton ensures only one card open at a time. 60px snap threshold, 120px auto-trigger.
- **`ContextMenu`** — desktop-only (`≥ 768px`). Intercepts `contextmenu` event, stays within viewport. z-index 100.

---

## Image Picker

The Image Picker lets users select a previously uploaded or generated image as the source for I2I / I2V / FLF2V generations, eliminating the download/re-upload friction.

### Entry Point

Triggered from `SourceMediaInput.svelte` via a **"Choose from library"** button. Opens as a bottom sheet on mobile (`< 768px`) or a centered modal on desktop (`≥ 768px`).

### Tabs

| Tab           | Endpoint                        | Key field                          |
| ------------- | ------------------------------- | ---------------------------------- |
| **Uploads**   | `GET /v1/library?source=upload` | asset ref → ordered `source_media` |
| **Generated** | `GET /v1/library?source=output` | asset ref → ordered `source_media` |

### Selection Behaviour

The picker emits a `MediaPickerSelection` (`assetRef`, `mediaType`, `previewUrl`, `prompt?`) to `SourceMediaInput.svelte`, which then updates the store:

- **Upload selected** → appends an `upload:<id>` draft item and labels it "From uploads"
- **Generated selected** → appends an `output:<id>` draft item and labels it "From generated"
- Draft refs are unique and preserve their insertion order; a selection only copies provenance prompt text for a blank draft's first source
- The picker remains available until the model-advertised source-media maximum is reached

### Store Fields (GenerationState)

| Field           | Type                 | Purpose                              |
| --------------- | -------------------- | ------------------------------------ |
| `sourceMedia`   | `SourceMediaDraft[]` | canonical ordered request sources    |
| `inputVideoUrl` | `string \| null`     | temporary legacy v2v input transport |

### Query Layer

`src/lib/queries/storage.ts` exports `storageKeys` and `uploadsInfiniteQueryOptions()` for cursor-based pagination of uploads.

---

## GPU Sessions

On-demand models (`provider.provisioning_mode === "on_demand"`, e.g. Aisha) require a per-user GPU session before generation. Card readiness on `/app/create` comes **only** from the authenticated `GET /v1/providers` runtime overlay (`model.runtime`) — never derived from session or deployment status scalars. `/app/sessions` manages the session itself: start, pause/resume, attach/remove additive deployments, and the two-call stop (`confirmed=false` preview, `confirmed=true` teardown) protocol.

Every durable `OperationResponse` — a session's `bootstrap_operation`, a deployment's `current_operation`, an attach/remove mutation's `202` body, or an `operation_updated` SSE frame — merges into one canonical, revision-ordered cache (`operationKeys.detail(id)` in `src/lib/queries/operations.ts`); only a strictly greater `revision` may replace a cached operation.

Key files: `src/lib/components/sessions/*.svelte`, `src/lib/queries/{sessions,operations,providers}.ts`, `src/lib/utils/{sessionState,deploymentEligibility}.ts`, `src/lib/services/eventStream.ts` (SSE dispatch/reconciliation).

Full implementation map, ownership, and recovery model: [`docs/features/gpu-sessions.md`](docs/features/gpu-sessions.md). Lifecycle/state-machine contract: [`docs/contracts/session-state-ux-contract.md`](docs/contracts/session-state-ux-contract.md). Manual staging smoke checklist: [`docs/testing/gpu-session-live-smoke.md`](docs/testing/gpu-session-live-smoke.md).

---

## Real-Time Events (SSE)

### Architecture

The app uses Server-Sent Events for real-time updates, with automatic fallback to polling.

```
EventStreamService (src/lib/services/eventStream.ts)
  ├── Lifecycle managed by (app)/+layout.svelte
  ├── Connects after auth, reconnects on failure
  ├── Dispatches to stores + TanStack Query cache
  └── Falls back to polling after 5 consecutive failures

Connection states: disconnected → connecting → connected
                                            → fallback (polling)
```

### Event Flow

| SSE Event             | Store Update                        | Query Cache Action                                                            |
| --------------------- | ----------------------------------- | ----------------------------------------------------------------------------- |
| `job.status_changed`  | `generationStore`, `activeJobStore` | Optimistic `setQueryData` on detail, `invalidateQueries` on terminal          |
| `job.progress`        | `generationStore.setProgress()`     | —                                                                             |
| `balance.updated`     | —                                   | Optimistic `setQueryData(['balance'])`, `invalidateQueries(['transactions'])` |
| `system.notification` | `notifications` store               | —                                                                             |

### Fallback Behavior

When SSE is unavailable or fails:

- `BalancePill` resumes 30s polling
- Jobs page resumes 5s polling for active jobs
- `createJobPoller` continues as before
- SSE retries every 60s in background

### Key Files

| File                                        | Purpose                         |
| ------------------------------------------- | ------------------------------- |
| `src/lib/api/events.ts`                     | SSE payload types + type guards |
| `src/lib/services/eventStream.ts`           | SSE connection service          |
| `src/lib/stores/eventStream.ts`             | Connection status store         |
| `src/lib/stores/notifications.ts`           | System notification store       |
| `src/lib/components/ui/SystemBanner.svelte` | Notification banner UI          |

---

## Common Commands

```bash
# Development
pnpm dev                    # Start dev server (localhost:5173)
pnpm build                  # Production build → build/
pnpm preview                # Preview production build locally

# Code Quality
pnpm check                  # svelte-check, fails on warnings
pnpm lint                   # ESLint, zero warnings allowed
pnpm knip                   # No unused files, exports, types, dependencies or binaries
pnpm format                 # Prettier

# Testing
pnpm test                   # Vitest
pnpm test:watch             # Watch mode

# API Types
pnpm gen:api                # Regenerate types from schema.json
```

---

## Environment Variables

```env
# .env (local dev)
VITE_API_BASE_URL=http://localhost:8000

# Cloudflare Pages (production)
VITE_API_BASE_URL=https://api.apex.example.com
```

---

## Build & Deploy

### Cloudflare Pages

- Build command: `pnpm install --frozen-lockfile && pnpm build`
- Output directory: `build`
- Node.js: `24.18.0` LTS (minimum compatible patch: `24.15.0`); `.node-version` is the source of truth
- pnpm: `10.32.0`
- Configure both Production and Preview environments with `NODE_VERSION=24.18.0` and
  `PNPM_VERSION=10.32.0`. Cloudflare Pages does not infer either value from `package.json`.
- No server-side functions — pure static SPA
- CORS handled by backend (`allow_origins` in Litestar config)

---

## Testing

### Frameworks

| Layer            | Tool                               | Command                    |
| ---------------- | ---------------------------------- | -------------------------- |
| Unit + component | Vitest + `@testing-library/svelte` | `pnpm test:unit`           |
| API mocking      | MSW (Mock Service Worker)          | (used inside Vitest & E2E) |
| E2E              | Playwright                         | `pnpm test:e2e`            |

### Rules — Non-Negotiable

> **Every new feature or bug fix must ship with tests. PRs that reduce coverage or break existing tests must not be merged.**

1. **New route/page** → add at minimum one Playwright E2E spec covering: renders without crash, authentication guard (if protected), and the primary happy-path interaction.
2. **New API interaction** → add or update MSW handlers in `src/mocks/handlers/` and a Vitest unit test covering success and the most likely failure case.
3. **New store** → unit test all exported functions: initial state, transitions, persistence (if any).
4. **New utility function** → unit test all branches.
5. **Bug fix** → add a regression test that would have caught the bug before fixing.

### MSW Usage Pattern

```ts
// Per-test override (failure scenario example)
import { server } from '../mocks/server';
import { failedRefreshHandler } from '../mocks/handlers/auth';

it('redirects to /login when refresh is revoked', async () => {
  server.use(failedRefreshHandler);
  // ... test body
});
```

- Default handlers in `src/mocks/handlers/index.ts` represent the happy path.
- Export named override handlers (e.g. `failedRefreshHandler`) from each handler file for use in negative-path tests.
- Never call the real API in unit tests. The harness records every unhandled MSW request, aborts it (it never reaches the network; MSW answers with a synthetic 500) and fails the test in `afterEach`. Register each required request explicitly, without catch-all handlers.
- `pnpm verify` runs check (`--fail-on-warnings`), lint (`--max-warnings 0`, unused variables are errors), knip, formatting, unit tests and the production build.
- `src/tests/i18n-keys.test.ts` resolves Paraglide message references with the TypeScript and Svelte parsers' scope analysis: every key needs a static `m.<key>` reference (call or plain reference), locale key sets must match, and dynamic access (`m[key]`, passing `m` as a value) is rejected.

### Playwright Usage Pattern

- Use the `authenticatedPage` fixture from `tests/e2e/fixtures/auth.fixture.ts` for all tests that require a logged-in user.
- Use `page.route(...)` for per-test API intercepts in E2E. Do not rely on a running backend.
- All E2E tests run against `pnpm preview` (production build), never `pnpm dev`.

### Running Tests

```bash
pnpm test:unit          # Vitest (fast, no browser)
pnpm test:unit:watch    # Watch mode for TDD
pnpm test:e2e           # Playwright (requires build)
pnpm test:e2e:mobile    # Chromium Android + WebKit iPhone projects
pnpm test:pwa           # Chromium PWA lifecycle and precache checks
pnpm test:e2e:ui        # Playwright interactive UI
pnpm test:all           # Unit + E2E (use before pushing)
```

### Coverage Targets

| Area                                            | Target                                              |
| ----------------------------------------------- | --------------------------------------------------- |
| Auth store (`src/lib/stores/auth.ts`)           | 100%                                                |
| API auth functions (`src/lib/api/auth.ts`)      | 100%                                                |
| API client middleware (`src/lib/api/client.ts`) | 100%                                                |
| Critical E2E journeys                           | login, auth guard, token refresh, generate, gallery |

---

## Code Style

- **Prettier** with Svelte plugin — `printWidth: 100`, `singleQuote: true`
- **ESLint** — `eslint-plugin-svelte` strict rules
- **No inline styles** — Tailwind utility classes only
- **Import convention:** relative imports within `$lib/`, `$app/` for SvelteKit internals
- **File naming:** `PascalCase.svelte` for components, `camelCase.ts` for modules

## Video frame extraction

`FrameExtractionSession` owns one credentialed native ranged decoder, bounded preview canvas,
and reusable full-resolution canvas per modal. Frames are captured locally, then uploaded
sequentially with `source_asset_ref` and actual decoded `source_timestamp_ms`, bounded by
`MediaOriginal.duration_ms`. A null duration makes extraction unavailable. Completed timestamps
are retained across batch retries. Native decode support is required; unsupported videos can
open the existing feedback dialog with their asset attached. There is no server extraction fallback.
See `docs/contracts/video-frame-extraction-fe-contract.md` for the canonical backend contract
and its real-device staging acceptance record; Android standalone PWA remains the open pre-launch gate.

## Video parameters (discovery-driven)

Create uses `videoLimits` over live discovery, the resolved mode, and source metadata.
Video aspect ratio, audio, prompt expansion and bounded seed have separate draft fields;
anchored modes omit the ratio and unsupported/null parameters are omitted. See the canonical
[Wan video contract](https://github.com/gearbox/apex/blob/master/docs/contracts/wan-video-contract.md).

## Source limits

Picker items and draft submission share `sourceMediaLimitViolation`. New uploads also preflight the
shared 20 MiB `MAX_UPLOAD_BYTES` app cap, which mirrors the backend `MAX_UPLOAD_SIZE_MB` setting;
keep them in sync until the backend publishes the limit. The effective file limit is the lower of
the app cap and the model's advertised cap. Source snapshots retain `MediaOriginal`; unavailable
sources take precedence over limits and missing metadata defers to the backend. Discovery owns
model limits: [contract](https://github.com/gearbox/apex/blob/master/docs/contracts/wan-video-contract.md).

## R2V prompt tokens

Reference chips insert exact `Image N` tokens at the remembered cursor. Generic-row removal
replaces references to that row with `[removed image]` and renumbers subsequent exact tokens.
Removed markers and out-of-range references block Generate until the prompt is fixed. There is no
reorder or Library R2V entry. See the
[contract](https://github.com/gearbox/apex/blob/master/docs/contracts/wan-video-contract.md).

## In-flight jobs

`isInFlight` classifies pending, queued and running jobs. They offer no Delete action.
Every failed optimistic deletion restores the row; `job_in_progress` displays the backend
message as a warning. See the [contract](https://github.com/gearbox/apex/blob/master/docs/contracts/wan-video-contract.md).
