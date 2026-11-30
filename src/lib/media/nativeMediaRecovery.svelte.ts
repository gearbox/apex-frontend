import { contentCredentialsRevision } from '$lib/services/contentCookie';
import { parseProtectedContentUrl } from './protectedContent';
import { recoverFromMediaError } from './mediaErrorRecovery';

export interface NativeMediaRecoveryOptions {
  element: () => HTMLMediaElement | null;
  src: () => string | null;
  preload: () => 'none' | 'metadata' | 'auto';
}

export interface NativeMediaRecovery {
  /** Wire to the element's `onerror`. */
  handleError(): Promise<void>;
  /** For tests and diagnostics only. */
  readonly state: 'idle' | 'probing' | 'waiting-for-content-credentials' | 'permanent';
}

const NETWORK_LOADING = 2;
const MEDIA_ERR_NETWORK = 2;
const MEDIA_ERR_SRC_NOT_SUPPORTED = 4;

type NativeFailureState = NonNullable<NativeMediaRecovery['state']>;

export function createNativeMediaRecovery(
  options: NativeMediaRecoveryOptions,
): NativeMediaRecovery {
  let lastContentCredentialsRevision: number | undefined;
  let sourceGeneration = 0;
  let lastObservedSource: string | null = null;
  let sourceObserved = false;
  let probeController: AbortController | null = null;
  let nativeFailureState = $state<NativeFailureState>('idle');
  let waitingForContentCredentials = $state<string | null>(null);
  let currentRevision = $state(0);

  // The factory runs from component initialization. This subscription and its effects therefore
  // live in the owning component's reactive scope and are cleaned up with that component.
  $effect(() => contentCredentialsRevision.subscribe((revision) => (currentRevision = revision)));

  $effect(() => {
    const currentSource = options.src();
    if (!sourceObserved) {
      lastObservedSource = currentSource;
      sourceObserved = true;
      return;
    }
    if (currentSource === lastObservedSource) return;

    // A source replacement invalidates any pending probe and its native-error classification.
    lastObservedSource = currentSource;
    sourceGeneration += 1;
    probeController?.abort();
    probeController = null;
    nativeFailureState = 'idle';
    waitingForContentCredentials = null;
  });

  $effect(() => {
    const revision = currentRevision;
    const source = options.src();
    const preload = options.preload();
    const element = options.element();
    if (lastContentCredentialsRevision === undefined) {
      // A fresh native-media element already starts its own initial fetch.
      lastContentCredentialsRevision = revision;
      return;
    }
    if (revision === lastContentCredentialsRevision) return;
    lastContentCredentialsRevision = revision;

    const waitingForRecovery = waitingForContentCredentials === source;
    const idlePreloadNone =
      preload === 'none' &&
      nativeFailureState !== 'permanent' &&
      element?.readyState === 0 &&
      element.networkState !== NETWORK_LOADING;

    // A revision helps only a confirmed credential failure or an intentionally idle lazy source.
    if (element && (waitingForRecovery || idlePreloadNone)) {
      waitingForContentCredentials = null;
      element.load();
    }
  });

  $effect(() => () => {
    probeController?.abort();
    probeController = null;
  });

  // Keep one attempt for the currently remembered URL, matching MediaVideo's existing behavior.
  let recoveryAttemptedFor: string | null = null;

  function isPossibleCredentialFailure(error: MediaError | null): boolean {
    return error?.code === MEDIA_ERR_NETWORK || error?.code === MEDIA_ERR_SRC_NOT_SUPPORTED;
  }

  function isCurrentAttempt(
    failedSrc: string,
    element: HTMLMediaElement,
    generation: number,
    controller: AbortController,
  ): boolean {
    return (
      !controller.signal.aborted &&
      sourceGeneration === generation &&
      options.src() === failedSrc &&
      options.element() === element
    );
  }

  async function handleError(): Promise<void> {
    const failedSrc = options.src();
    const element = options.element();
    if (!failedSrc || !element || recoveryAttemptedFor === failedSrc) return;
    if (!isPossibleCredentialFailure(element.error)) return;
    const target = parseProtectedContentUrl(failedSrc);
    if (!target) return;

    recoveryAttemptedFor = failedSrc;
    nativeFailureState = 'probing';
    const generation = sourceGeneration;
    const controller = new AbortController();
    probeController = controller;

    const recovery = await recoverFromMediaError(target, element.error, {
      signal: controller.signal,
      onUnauthorized: () => {
        if (!isCurrentAttempt(failedSrc, element, generation, controller)) return false;
        nativeFailureState = 'waiting-for-content-credentials';
        waitingForContentCredentials = failedSrc;
        return true;
      },
    });
    if (!isCurrentAttempt(failedSrc, element, generation, controller)) return;
    if (!recovery.retry) {
      if (recovery.failure !== 'authentication') nativeFailureState = 'permanent';
      return;
    }

    waitingForContentCredentials = null;
    nativeFailureState = 'idle';
    // Retry the exact stable URL once; a second failure retains the native error state.
    if (element.error !== null) element.load();
  }

  return {
    handleError,
    get state() {
      return nativeFailureState;
    },
  };
}
