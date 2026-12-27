# Authentication

Scope: `src/lib/api/{auth,client,oauth*}.ts`, `src/lib/stores/auth.ts`, auth and OAuth routes. Backend contract: `gearbox/apex/docs/contracts/oauth-contract.md`.

## Session tokens

The access token stays in memory. The refresh token is stored in local storage. The API client adds
the access token to authenticated requests and attempts one silent refresh after a 401. A definitive
refresh failure clears session state and redirects to `/login?redirect=<current_path>`. The backend
rotates refresh tokens by family; `token_reuse_detected` and `account_inactive` identify revoked
sessions.

`(app)/+layout.svelte` checks the in-memory access token first, then attempts silent refresh when a
refresh token is stored. With neither credential it redirects to `/login`; while auth is being
checked, the protected layout shows a skeleton.

OAuth login and signup share the same fresh-auth transition as password login. The callback captures
the fragment synchronously and strips it with `replaceState()` before making a request. Login codes
are redeemed once; signup details are kept in `sessionStorage` under
`apex:oauth:pending-signup` while the user reads legal documents. Opaque codes and tickets are never
logged or put in URLs after dispatch.

Both token-producing OAuth endpoints reuse `completeFreshAuth()` in `src/lib/api/auth.ts`; this keeps
auth transitions, profiles, app-state reset and credentialed requests identical to password login.

## Email verification

The first verified email earns the sign-up bonus. Its amount changes at runtime, so texts read it
from `GET /v1/billing/signup-bonus` and show nothing when it is 0 or the request fails. While the
email is unverified, `(app)/+layout.svelte` refreshes the profile on window focus, and `AppShell`
shows `VerifyEmailBanner` in the page flow: pages own the space above the bottom tabs.

## Sensitive values

Access and refresh tokens, OAuth codes and tickets, and user-provided credentials are never logged.
The API callback fragment is transient; signup handoff data stays in session storage only for the
current tab. Feature-specific persistence rules live with the owning feature.

## Tests that guard this

- `src/lib/api/auth.test.ts`
- `src/lib/api/client.test.ts`
- `src/lib/api/oauth.test.ts`
- `src/lib/stores/auth.test.ts`
- `src/lib/components/layout/VerifyEmailBanner.test.ts`
- `tests/e2e/auth/oauth.spec.ts`
- `tests/e2e/auth/session-isolation.spec.ts`
- `tests/e2e/auth/verify-email-banner.spec.ts`
