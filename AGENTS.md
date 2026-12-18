# CLAUDE.md — Apex Frontend

## Project Overview

This is **apex-frontend** — the Progressive Web App for the Apex AI content generation platform. It's a SvelteKit-based SPA that talks to the Apex REST API (a separate repository: `gearbox/apex`).

The app lets users generate AI images/videos, browse their gallery, manage tokens, and purchase credits. It targets both mobile (primary) and desktop.

---

## Tech Stack

| Layer           | Choice                                                     | Notes                                                    |
| --------------- | ---------------------------------------------------------- | -------------------------------------------------------- |
| Framework       | SvelteKit 2.x                                              | Static adapter (`@sveltejs/adapter-static`)              |
| Language        | TypeScript                                                 | Strict mode, no `any`                                    |
| Styling         | Tailwind CSS 4.x                                           | Utility-first, theme via CSS variables                   |
| State           | Svelte 5 runes, legacy stores, `@tanstack/svelte-query` v6 | Local/page state, app-wide state, and server-state cache |
| API Client      | `openapi-fetch`                                            | Type-safe, generated from backend OpenAPI schema         |
| PWA             | `@vite-pwa/sveltekit`                                      | Service worker, manifest, offline caching                |
| Icons           | `@lucide/svelte`                                           | Tree-shakeable SVG icons                                 |
| Package Manager | pnpm                                                       | Lockfile committed                                       |
| Linting         | ESLint + Prettier + `eslint-plugin-svelte`                 | Enforced in CI                                           |
| i18n            | Paraglide JS                                               | Locales en / ru / sr (`messages/`)                       |
| Tests           | Vitest + Testing Library + MSW; Playwright                 | Unit, component, API-mocking, and E2E tests              |
| Hosting         | Cloudflare                                                 | Static build (see `docs/cloudflare-pages-build.md`)      |

---

## Code map

- `src/lib/`: `api`, `queries`, `stores`, `services`, `components/<area>`, `studio`, `media`, `library`, `product`, `navigation`, `integrations`, `legal`, `i18n`, `themes`, `utils`, `pwa`.
- `src/routes/`: `(auth)`, `(legal)`, `(connect)`, `(app)/(shell)` standard app pages, and `(app)/(workspace)` full-height Studio and interview workspaces.
- `src/mocks/`: MSW handlers, factories, and fixtures.
- `tests/e2e/`: Playwright specs and fixtures.
- `messages/`: Paraglide locale catalogs.
- `docs/features/`: feature invariants and implementation maps.
- `docs/contracts/`: frontend/backend contracts.

Find a file with Glob/grep; the directory tells you its layer.

## Architecture Principles

### Layered Frontend Architecture

```
Routes (Pages)  →  Components (UI)  →  Stores (State)  →  API Client (Network)
      ↓                  ↓                   ↓                    ↓
  SvelteKit         Svelte 5          Runes / stores       openapi-fetch
  routing           components         + TanStack Query       typed client
```

- **Routes** — page-level composition, data loading, guards
- **Components** — may import error types and guards from `$lib/api/*` and call one-shot action wrappers (upload, OAuth start, legal accept, admin actions); never construct requests with the `openapi-fetch` client
- **Stores** — auth state, theme, UI state; server data via TanStack Query
- **API Client** — single `openapi-fetch` instance with auth interceptor

### Key Conventions

1. **TypeScript strict** — no `any`, no `@ts-ignore` without justification
2. **Components are single-file `.svelte`** — no separate CSS/JS files
3. **No new barrel files** — existing media entry points are `src/lib/media/index.ts` and `src/lib/media/save/index.ts`
4. **Tailwind utilities first**; use scoped `<style>` only when utilities cannot express it (75 of 275 components have one)
5. **Reactive stores for cross-component state** — auth, theme, UI; component-local state uses `$state`
6. **TanStack Query for server state** — no manual fetch+useState patterns for API data
7. **Mobile-first** — all CSS starts with mobile, `md:` breakpoint for desktop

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

`docs/BACKEND_API_REFERENCE.md` provides a stable reference for the full API surface, enums, and auth model.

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
pnpm test:unit              # Vitest
pnpm test:unit:watch        # Watch mode
pnpm verify                 # Local quality, unit, and build gate
pnpm build:vex              # Build Vex product
pnpm build:synthara         # Build Synthara product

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

Deployment, Node and pnpm versions: `docs/cloudflare-pages-build.md` (canonical) and `.node-version`.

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
- **Import convention:** relative imports within `$lib/`, `$app/` for SvelteKit internals
- **File naming:** `PascalCase.svelte` for components, `camelCase.ts` for modules

## Before you change code in an area, read its doc

Open the doc yourself; it may not load automatically in your tool.

| Area                    | Read                                 | Covers                                                                                                    |
| ----------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| Auth, OAuth and refresh | `docs/features/auth.md`              | Auth APIs, stores, OAuth UI and routes; backend contract: `gearbox/apex/docs/contracts/oauth-contract.md` |
| Create and generation   | `docs/features/create.md`            | Create UI, generation drafts, media picker and video inputs                                               |
| Library and jobs        | `docs/features/library.md`           | Asset actions, deletion, paging and job lifecycle                                                         |
| Real-time events        | `docs/features/realtime-events.md`   | SSE, event state, cache updates and polling fallback                                                      |
| Themes and layout       | `docs/features/themes-and-layout.md` | Theme tokens, responsive navigation and shell                                                             |
| GPU sessions            | `docs/features/gpu-sessions.md`      | Session and operation caches, events and recovery                                                         |
| Protected media         | `docs/features/protected-media.md`   | Media URL validation, credentials, recovery and frame extraction                                          |
| Suno link and imports   | `docs/features/suno-link.md`         | OAuth connection, song imports and Suno cover imports                                                     |
| Suno generation         | `docs/features/suno-generation.md`   | Generation, voice, options and cache rules                                                                |
| Track audio             | `docs/features/track-audio.md`       | Audio versions and per-track import, upload and keep flows                                                |
| Artist interviews       | `docs/features/artist-interview.md`  | Interview messages, memory drafts and track ideas                                                         |
| Product profiles        | `docs/features/product-profiles.md`  | Product configuration and capability-gated destinations                                                   |
| MSW mocks               | `src/mocks/AGENTS.md`                | Handlers, factories and unhandled-request policy                                                          |
| Playwright              | `tests/e2e/AGENTS.md`                | Fixtures, intercepts and the production preview                                                           |
