# Real-time events

Scope: `src/lib/services/eventStream.ts`, event stores, event consumers, and query invalidation.

## Connection and fallback

The app connects the event stream after authentication and reconnects with bounded exponential
backoff. Five consecutive failures switch the stream to fallback polling; the client retries the
stream every 60 seconds. When the stream is healthy, jobs and balances stop their fallback polling.
Active jobs poll every 5 seconds while disconnected; the balance query polls every 30 seconds. A
job's one-shot poller continues independently until that job reaches a terminal state or its retry
budget is exhausted.

## Event effects

- `job.status_changed` updates generation and active-job state, patches the job detail cache, and
  invalidates it on terminal status.
- `job.progress` updates the generation progress store.
- `balance.updated` patches the balance cache and invalidates transactions.
- `system.notification` updates the notification store.

The same event service also reconciles GPU operations, Studio runs, Suno generations, artist
interviews, and memory drafts. Revision-ordered caches accept only newer revisions; see the
[gpu-sessions](gpu-sessions.md), [suno-generation](suno-generation.md), and
[artist-interview](artist-interview.md) docs for feature-specific recovery rules.

## Tests that guard this

- `src/lib/services/eventStream.test.ts`
- `src/lib/stores/eventStream.test.ts`
- `src/lib/stores/notifications.test.ts`
- `src/lib/components/sessions/OperationProgress.fallback.test.ts`
