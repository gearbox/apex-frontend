# Auth

Scope: Auth APIs, OAuth UI, and auth routes.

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
