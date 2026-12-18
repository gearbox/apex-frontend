# MSW mocks

Scope: MSW handlers, factories, fixtures, and the test server.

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
