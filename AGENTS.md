# Apex Frontend — Agent Guide

## Overview

`apex-frontend` is a static SvelteKit PWA for the `gearbox/apex` REST API. It provides AI image and video generation, media library, GPU sessions, music studio and artist interviews. Builds are product-specific: Vex and Synthara.

## Tech stack

- SvelteKit 2, Svelte 5, TypeScript strict mode, Tailwind CSS 4.
- State: Svelte 5 runes for local and page-owned state; legacy stores for app-wide state; `@tanstack/svelte-query` v6 for server state.
- Network: `openapi-fetch`, generated from `src/lib/api/schema.json`.
- PWA: `@vite-pwa/sveltekit`; i18n: Paraglide JS, locales en / ru / sr in `messages/`.
- Tests: Vitest, Testing Library, MSW and Playwright.
- Hosting: Cloudflare static build; see `docs/cloudflare-pages-build.md`, including its build memory budget.

## Code map

- `src/lib/`: `actions`, `activity`, `api`, `content`, `queries`, `stores`, `services`, `components/<area>`, `studio`, `media`, `library`, `product`, `navigation`, `integrations`, `legal`, `i18n`, `themes`, `utils`, `pwa`.
- `src/routes/`: `(auth)`, `(legal)`, `(connect)`, `(app)/(shell)` for standard pages, `(app)/(workspace)` for full-height Studio and interview workspaces, plus `offline`.
- `src/mocks/`: MSW handlers, factories and fixtures; `tests/e2e/`: Playwright specs and fixtures.
- `site/`: the landing page at synthara.app, a separate workspace package.
- `messages/`: Paraglide catalogs; `docs/features/`: area rules; `docs/contracts/`: frontend/backend contracts.

Find a file with Glob/grep; the directory tells you its layer.

## Architecture & state

Server reads and cache writes go through option factories in `src/lib/queries/`. Components may import error types and guards from `$lib/api/*` and call one-shot action wrappers (upload, OAuth start, legal accept, admin actions); components do not call the `openapi-fetch` client (ESLint `no-restricted-imports`). The only `openapi-fetch` instance is `src/lib/api/client.ts`; never create another. Use runes for local/page state and legacy stores for app-wide state.

With TanStack Svelte Query v6, pass an accessor to `createQuery` and `createMutation` (for example, `createQuery(() => options)`). Read query and mutation result fields directly, without `$`. Use `untrack(() => value)` when taking stable snapshots of props in modals or components.

## UI invariants

Use these in implementation and review; feature prompts may cite them by number.

- **U1 — Snapshot before await.** A submit builds its payload from the values on screen before the first `await` and records only that snapshot. It decides “changed?” against the server copy in the cache, never against a locally kept original. It claims “Saved” only if the form still matches the snapshot.
- **U2 — Entity identity.** A route component reused across a param change is remounted by key (`{#key projectId:trackId}`), so no editor state, draft or mutation state carries over to another entity.
- **U3 — Late results.** Capture a session (`componentSession` / session tracker) before awaiting. If the page, sheet or entity changed, the result may only toast: never close, reset, navigate or write errors into the newer form.
- **U4 — Refetch errors.** A full error panel appears only on `isLoadingError`. With data on screen (a loaded empty list counts), a refetch, next-page or background failure shows a non-blocking notice with retry and never unmounts content or drafts. A scroll sentinel is disabled through `autoPagingBlocked(query)` (`src/lib/queries/pagination.ts`), so a failed page waits for that retry.
- **U5 — Drafts.** Typed text is never discarded by a breakpoint change, a remount or a save of something else. There is one page-owned draft per logical form, shared by its responsive views.
- **U6 — Mobile/PWA and accessibility.** Safe-area insets on every custom top bar and scroll area. Every edit or confirm dialog has explicit Cancel, Escape, focus in and focus return. One `<h1>` per page; no `window.confirm`. Counted labels instead of plurals, and the app locale for dates.
- **U7 — Concurrent mutations.** Writes to the same entity or list share a TanStack mutation `scope`, set in the options factory, which takes the id; they apply in submission order. A form keeps its own `saving` flag for the whole operation and never resets a pending mutation on input (`reset()` does not cancel the request). A response or rollback never replaces a shared list wholesale: merge into the current cache, then reconcile from the server once the last list mutation settles.

## Invariants everywhere

- **Product:** never branch on a product id; add a `ProductProfile` field in `src/lib/product/profiles.ts` (ESLint `no-restricted-syntax`). Non-admin UI shows the product brand, never “Apex” (`docs/features/product-profiles.md`).
- **Strings:** every user-visible string is `m.<key>()`, with a static reference present in en/ru/sr (`src/tests/i18n-keys.test.ts`).
- **User content:** prompts, lyrics, voice names, OAuth codes and tickets, and tokens are never logged, put in URLs or persisted beyond what their feature doc allows.
- **Protected media:** bytes and URLs go only through `src/lib/media` / `parseProtectedContentUrl` (`docs/features/protected-media.md`).
- **Caches:** where an entity carries a `revision`, only a strictly greater revision replaces the cached copy (`docs/features/gpu-sessions.md`, `docs/features/suno-generation.md`).
- **Paging:** use cursors (`has_more`, `next_cursor`); there is no total.
- **Idempotency:** mutation endpoints that take an idempotency key get `generateIdempotencyKey()`.
- **Layout:** mobile first; `md:` (768 px) is desktop.
- **Browsers:** `docs/contracts/browser-support.md` is the support floor; features add no exceptions.

## Conventions & style

- TypeScript strict; no `any` or unjustified `@ts-ignore`. Components are single-file `.svelte`; no new barrel files. Existing media entry points: `src/lib/media/index.ts` and `src/lib/media/save/index.ts`.
- Tailwind utilities first; scoped `<style>` only for what utilities cannot express. Import relatively within `$lib/`; use `$app/` for SvelteKit internals.
- ESLint, Prettier (print width 100, single quotes) and `svelte/require-each-key` enforce style and keyed each blocks. Component files use `PascalCase.svelte`; modules use `camelCase.ts`.

## Testing

- Every feature and bug fix ships with tests. Add regression tests for fixes.
- New route/page: add a Playwright spec for rendering, auth guard if protected, and its primary happy path.
- New API interaction: add an MSW handler and a Vitest success and likely-failure test. Unhandled MSW requests fail the test; do not allow real network requests.
- New store: test exported functions, initial state, transitions and persistence. New utility: test all branches.
- Vitest picks up `src/**/*.test.ts`; E2E specs live in `tests/e2e/<feature>/` and run against the production build with `pnpm preview`.
- PRs that reduce coverage or break existing tests must not be merged. Critical E2E journeys are login, auth guard, token refresh, generate and library.
- Coverage floors for the auth modules are enforced in `vitest.config.ts` (`pnpm test:coverage`, part of `verify` and CI); raise them with tests, never lower them.

## Commands & gate

- `pnpm verify` runs the local quality, coverage, unit and build gate; `pnpm test:unit` is coverage-free; `pnpm test:e2e:chromium`, `pnpm test:e2e:mobile`, `pnpm test:pwa` run browser checks.
- `pnpm build:vex` / `pnpm build:synthara` build products; `pnpm gen:api` regenerates API types after updating `src/lib/api/schema.json` (then run `pnpm check`).
- Refresh `src/lib/api/schema.json` from a running backend's `/docs/openapi.json`, then run `pnpm gen:api` and `pnpm check`.
- `docs/BACKEND_API_REFERENCE.md` is the stable reference for the API surface, enums and auth model.
- API base URL: `VITE_API_BASE_URL`, default `http://localhost:8000` in `src/lib/utils/constants.ts`. Deployment and Node/pnpm versions: `docs/cloudflare-pages-build.md` and `.node-version`.

## Read before changing an area

Codex does not load feature docs automatically; use this table. Claude Code pointer rules are accelerators; this table is the guaranteed route.

| Area                    | Read                                 | Covers                                                                                  |
| ----------------------- | ------------------------------------ | --------------------------------------------------------------------------------------- |
| Auth, OAuth and refresh | `docs/features/auth.md`              | Auth APIs, stores, OAuth UI and routes; `gearbox/apex/docs/contracts/oauth-contract.md` |
| Create and generation   | `docs/features/create.md`            | Create UI, generation drafts, media picker and video inputs                             |
| Library and jobs        | `docs/features/library.md`           | Asset actions, deletion, paging and job lifecycle                                       |
| Real-time events        | `docs/features/realtime-events.md`   | SSE, event state, cache updates and polling fallback                                    |
| Themes and layout       | `docs/features/themes-and-layout.md` | Theme tokens, responsive navigation and shell                                           |
| GPU sessions            | `docs/features/gpu-sessions.md`      | Session and operation caches, events and recovery                                       |
| Protected media         | `docs/features/protected-media.md`   | Media URL validation, credentials, recovery and frame extraction                        |
| Suno link and imports   | `docs/features/suno-link.md`         | OAuth connection, song imports and Suno cover imports                                   |
| Suno generation         | `docs/features/suno-generation.md`   | Generation, voice, options and cache rules                                              |
| Timelines               | `docs/features/timeline.md`          | Timeline page, waveform viewport, playback, versions and exports                        |
| Track audio             | `docs/features/track-audio.md`       | Audio versions and per-track import, upload and keep flows                              |
| Cast                    | `docs/features/cast.md`              | Cast members, references, holds and the artist performer link                           |
| Artist interviews       | `docs/features/artist-interview.md`  | Interview messages, memory drafts and track ideas                                       |
| Product profiles        | `docs/features/product-profiles.md`  | Product configuration and capability-gated destinations                                 |
| MSW mocks               | `src/mocks/AGENTS.md`                | Handlers, factories and unhandled-request policy                                        |
| Playwright              | `tests/e2e/AGENTS.md`                | Fixtures, intercepts and production preview                                             |
| Landing page            | `site/AGENTS.md`                     | Content, line, scroll, music, tests and deploy of synthara.app                          |

## Maintaining these docs

- `AGENTS.md` is the one root file for every agent; `CLAUDE.md` only imports it. Never add content to `CLAUDE.md`, and never `@`-import from `AGENTS.md`.
- A rule true everywhere goes here. An area rule goes in `docs/features/<area>.md`. A per-file fact goes in that file's header comment.
- A new area gets a feature doc, a routing row, and a `.claude/rules/<area>.md` pointer of the same name. Nested docs are `AGENTS.md`, never `CLAUDE.md`.
- Never paste phase or decision IDs. Budgets, routing, pointer globs and paths are enforced by `src/tests/agent-docs.test.ts`.
