# GPU sessions

Scope: `src/lib/components/sessions/`, session, operation and provider queries, and Sessions/Create routes. Lifecycle contract: `docs/contracts/session-state-ux-contract.md`.

This is an implementation map, not a restatement of the contract. For lifecycle semantics, card
states, SSE event payloads, and the operation-cache merge rule, see
[`docs/contracts/session-state-ux-contract.md`](../contracts/session-state-ux-contract.md).

## Ownership

| Concern | Owner | Notes |
| --- | --- | --- |
| Provider catalog / runtime | `GET /v1/providers` via `src/lib/queries/providers.ts` | Sole authority for Create model-card readiness (`deriveCardState` in `src/lib/utils/sessionState.ts`). Never combined with session/deployment scalars to derive a third state. |
| Session list | `src/lib/queries/sessions.ts` (`sessionsListQueryOptions`) | Navigation/list summary only — thin `GpuSessionListItemResponse` projection, no operation bodies. |
| Session detail | `src/lib/queries/sessions.ts` (`sessionDetailQueryOptions`) | Session/deployment management surface. Full `GpuSessionResponse`, ingested through the operation cache on every fetch. |
| Operation cache | `src/lib/queries/operations.ts` | Live progress. Canonical, revision-ordered store for every `OperationResponse`, regardless of source. |
| SSE | `src/lib/services/eventStream.ts` | Incremental `operation_updated` frames apply directly; `status_changed` and `deployment_status_changed` are debounced REST-invalidation signals. |
| Fallback GET | `operationQueryOptions` in `src/lib/queries/operations.ts` | Recovery only — bounded polling while SSE is down, and only for non-terminal operations. |

## Query/cache keys

```ts
providerKeys.catalog()                 // src/lib/queries/providers.ts
sessionKeys.list(includeTerminal)      // src/lib/queries/sessions.ts
sessionKeys.detail(sessionId)          // src/lib/queries/sessions.ts
operationKeys.detail(operationId)      // src/lib/queries/operations.ts — gcTime: Infinity
```

Every embedded `OperationResponse` — a session's `bootstrap_operation`, a deployment's
`current_operation`, an attach/remove mutation's `202` body, an `operation_updated` SSE frame, or
the SSE-down fallback GET — merges into `operationKeys.detail(id)` through
`upsertOperation()`/`ingestSessionSnapshot()`, gated by `incoming.revision > cached.revision`
(revision `0` is a valid first write, never treated as absent).

## Main frontend surfaces

| Surface | File |
| --- | --- |
| Create page session integration | `src/routes/(app)/(shell)/app/create/+page.svelte` |
| Sessions page | `src/routes/(app)/(shell)/app/sessions/+page.svelte` |
| Start-a-session panel (Sessions page) | `src/lib/components/sessions/StartSessionPanel.svelte` |
| Session status panel (Create page) | `src/lib/components/sessions/CreateSessionPanel.svelte` |
| SessionCardContainer | `src/lib/components/sessions/SessionCardContainer.svelte` |
| SessionCard | `src/lib/components/sessions/SessionCard.svelte` |
| DeploymentRow | `src/lib/components/sessions/DeploymentRow.svelte` |
| OperationProgress | `src/lib/components/sessions/OperationProgress.svelte` |
| AttachDeploymentSheet | `src/lib/components/sessions/AttachDeploymentSheet.svelte` |
| RemoveDeploymentModal | `src/lib/components/sessions/RemoveDeploymentModal.svelte` |
| StopSessionModal | `src/lib/components/sessions/StopSessionModal.svelte` |
| Card-state derivation | `src/lib/utils/sessionState.ts` (`deriveCardState`, `isGenerateEnabled`, `canStartSession`) |
| Attach/remove eligibility | `src/lib/utils/deploymentEligibility.ts` |
| REST client functions | `src/lib/api/sessions.ts`, `src/lib/api/events.ts` |

Create card readiness comes only from the authenticated provider runtime overlay. Sessions manage
start, pause/resume, additive deployment attach/remove, and stop with a non-destructive
`confirmed=false` preview followed by `confirmed=true` teardown.

## Recovery model

- **Healthy SSE**: zero normal operation polling. `operation_updated` frames apply directly by
  revision; status events invalidate session detail and the authenticated providers query under
  one per-session ~250 ms trailing debounce.
- **Fallback**: `isSSEFallback` switches session list/detail to bounded polling (8 s) and operation
  detail to bounded polling (3 s), but only while the cached operation is non-terminal. A known
  terminal operation causes zero fallback GET.
- **Reconnect**: a fresh connection triggers session-detail reconciliation, then resumes normal
  zero-polling SSE behavior.
- **Revision-safe operations**: only `incoming.revision > cached.revision` may replace a cached
  operation, so a stale REST response arriving after a newer SSE frame can never regress the UI,
  and vice versa.
- **Independent provider/session snapshots**: the unversioned provider and session endpoints may
  transiently disagree after invalidation. Rendering does not wait for agreement or synthesize a
  third state: Create reads readiness from provider runtime; Sessions reads lifecycle from session
  detail.

## Non-goals

- The frontend does not own GPU capacity policy (admission control, scheduling, or bin-packing).
- Runtime state is rendered from `model.runtime`, never derived from session or deployment status.
- The frontend never estimates operation ETA, throughput, or percentage from work counts;
  `progress.eta_seconds` is the only ETA and is `null` unless backend-derived from live throughput.
- `model.provisioning` hints are coarse display text only.
- Worker pooling, multiplexing, and predictive capacity management are backend concerns.

## Tests that guard this

- `src/lib/queries/sessions.test.ts`
- `src/lib/queries/operations.test.ts`
- `src/lib/components/sessions/OperationProgress.fallback.test.ts`
- `src/lib/components/sessions/SessionCard.test.ts` (failed attach)
- `src/lib/services/eventStream.test.ts`
- `tests/e2e/create/card-state-machine.spec.ts` (stale or unreachable session on Create)
- `tests/e2e/sessions/gpu-session-lifecycle.spec.ts`
- `tests/e2e/sessions/sessions-mobile.spec.ts`

Playwright specs force the SSE ticket to `503`; the healthy SSE-to-fallback chain is covered by
`OperationProgress.fallback.test.ts`, while lifecycle E2E coverage exercises the consequences of
bounded fallback polling.
