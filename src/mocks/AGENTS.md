# MSW mocks

Scope: `src/mocks/` handlers, factories, fixtures, and the test server.

## Handler patterns

Default handlers in `src/mocks/handlers/index.ts` represent the happy path. Export named override
handlers from each handler module for negative-path tests, and install them with `server.use(...)`.
Never call a real API in unit tests. The harness records each unhandled request, aborts it before it
reaches the network, returns a synthetic 500, and fails the test in `afterEach`. Register each
required request explicitly without catch-all handlers.

Keep data factories in `src/mocks/factories/` and fixtures in `src/mocks/fixtures/`. The mock API
base is `http://localhost:8000`, matching the `VITE_API_BASE_URL` default.

`src/tests/msw-unhandled.test.ts` enforces the unhandled-request policy. Vitest includes
`src/**/*.test.ts`; Playwright specs live under `tests/e2e/`.

## Tests that guard this

- `src/tests/msw-unhandled.test.ts`
- `src/mocks/handlers/chat.test.ts`
- `src/mocks/handlers/suno-generation.test.ts`
