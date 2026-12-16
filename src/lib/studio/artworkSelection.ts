import type { SessionTracker } from '$lib/utils/sessionTracker';

export interface SelectionToken {
  readonly signal: AbortSignal;
  readonly current: boolean;
}

/** Owns the latest artwork load and makes stale asynchronous results inert. */
export function createArtworkSelection(session: SessionTracker) {
  let controller: AbortController | null = null;
  let generation = 0;

  function cancel(): void {
    controller?.abort();
    controller = null;
    generation += 1;
  }

  function begin(): SelectionToken {
    cancel();
    const id = generation;
    const capturedSession = session.capture();
    const nextController = new AbortController();
    controller = nextController;

    return {
      signal: nextController.signal,
      get current() {
        return (
          generation === id &&
          controller === nextController &&
          !nextController.signal.aborted &&
          capturedSession.active
        );
      },
    };
  }

  return { begin, cancel };
}
