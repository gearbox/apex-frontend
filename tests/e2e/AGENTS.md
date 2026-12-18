# Playwright E2E

Scope: Playwright fixtures, specs, API intercepts, and production preview.

### Playwright Usage Pattern

- Use the `authenticatedPage` fixture from `tests/e2e/fixtures/auth.fixture.ts` for all tests that require a logged-in user.
- Use `page.route(...)` for per-test API intercepts in E2E. Do not rely on a running backend.
- All E2E tests run against `pnpm preview` (production build), never `pnpm dev`.
