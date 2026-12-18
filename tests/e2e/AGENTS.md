# Playwright E2E

Scope: `tests/e2e/` fixtures, specs, API interception, and production preview execution.

Use the `authenticatedPage` fixture from `tests/e2e/fixtures/auth.fixture.ts` for tests that require
an authenticated user. Use `page.route(...)` for per-test API intercepts; E2E tests do not rely on a
running backend. Specs live under `tests/e2e/<feature>/`.

All E2E tests run against `pnpm preview` using the production build, never `pnpm dev`. Responsive
and install-mode checks use the shared browser fixtures and helpers in `tests/e2e/fixtures/`.

## Tests that guard this

- `tests/e2e/auth/login.spec.ts`
- `tests/e2e/library/library.spec.ts`
- `tests/e2e/pwa/lifecycle.spec.ts`
- `playwright.config.ts`
