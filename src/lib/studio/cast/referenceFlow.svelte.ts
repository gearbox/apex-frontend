import type { UploadResponse } from '$lib/api/upload';
import type { SessionTracker } from '$lib/utils/sessionTracker';

type ReferenceFlowStep = 'idle' | 'uploading' | 'attaching' | 'attach_failed' | 'done' | 'error';
export type ReferenceFlowMode =
  { kind: 'add'; label: string } | { kind: 'replace'; referenceId: string };

interface ReferenceFlowState {
  step: ReferenceFlowStep;
  error: unknown;
  lastUploadedRef: string | null;
}

interface ReferenceFlowOptions {
  memberId: string;
  session: SessionTracker;
  mutations: {
    upload: (file: File, signal: AbortSignal) => Promise<UploadResponse>;
    attach: (body: { label: string; asset: string }) => Promise<unknown>;
    replace: (referenceId: string, asset: string) => Promise<unknown>;
  };
  onDone?: () => void;
  onLateDone?: () => void;
  onLateError?: (error: unknown) => void;
}

/** Owns device upload → reference attach and retries only the attach step. */
export function createReferenceFlow(options: ReferenceFlowOptions) {
  const memberId = options.memberId;
  const state = $state<ReferenceFlowState>({ step: 'idle', error: null, lastUploadedRef: null });
  let pendingMode: ReferenceFlowMode | null = null;

  function getAssetRef(result: UploadResponse): string | null {
    return result.media.asset_ref ?? null;
  }

  function isBusy(): boolean {
    return state.step === 'uploading' || state.step === 'attaching';
  }

  function finish(session: { active: boolean }): void {
    state.step = 'done';
    if (session.active) options.onDone?.();
    else options.onLateDone?.();
  }

  async function send(assetRef: string, mode: ReferenceFlowMode, session: { active: boolean }) {
    state.step = 'attaching';
    try {
      if (mode.kind === 'add')
        await options.mutations.attach({ label: mode.label, asset: assetRef });
      else await options.mutations.replace(mode.referenceId, assetRef);
      state.error = null;
      finish(session);
      return true;
    } catch (error) {
      if (session.active) {
        state.step = 'attach_failed';
        state.error = error;
      } else {
        state.step = 'attach_failed';
        state.error = error;
        options.onLateError?.(error);
      }
      return false;
    }
  }

  async function submitDevice(file: File, mode: ReferenceFlowMode): Promise<void> {
    if (isBusy()) return;
    const session = options.session.capture();
    const modeSnapshot = { ...mode } as ReferenceFlowMode;
    pendingMode = modeSnapshot;
    state.error = null;
    state.lastUploadedRef = null;
    state.step = 'uploading';
    const controller = new AbortController();
    try {
      const uploaded = await options.mutations.upload(file, controller.signal);
      const assetRef = getAssetRef(uploaded);
      if (!assetRef) throw new Error('cast_upload_missing_asset');
      state.lastUploadedRef = assetRef;
      await send(assetRef, modeSnapshot, session);
    } catch (error) {
      state.error = error;
      state.step = 'error';
      if (!session.active) options.onLateError?.(error);
    }
  }

  async function attachExisting(assetRef: string, mode: ReferenceFlowMode): Promise<void> {
    if (isBusy()) return;
    const session = options.session.capture();
    pendingMode = { ...mode } as ReferenceFlowMode;
    state.error = null;
    state.lastUploadedRef = assetRef;
    await send(assetRef, pendingMode, session);
  }

  async function retryAttach(): Promise<void> {
    if (isBusy() || state.step !== 'attach_failed' || !pendingMode || !state.lastUploadedRef)
      return;
    const session = options.session.capture();
    state.error = null;
    await send(state.lastUploadedRef, pendingMode, session);
  }

  function reset(): void {
    if (isBusy()) return;
    state.step = 'idle';
    state.error = null;
    state.lastUploadedRef = null;
    pendingMode = null;
  }

  return {
    memberId,
    state,
    get busy() {
      return isBusy();
    },
    submitDevice,
    attachExisting,
    retryAttach,
    reset,
  };
}
