import type { UploadResponse } from '$lib/api/upload';
import type { SessionTracker } from '$lib/utils/sessionTracker';

type ReferenceFlowStep =
  'idle' | 'uploading' | 'attaching' | 'attach_failed' | 'upload_failed' | 'done';
export type ReferenceFlowMode =
  { kind: 'add'; label: string } | { kind: 'replace'; referenceId: string };
export type ReferenceSource =
  { kind: 'library'; assetRef: string } | { kind: 'device'; file: File };

interface ReferenceFlowState {
  step: ReferenceFlowStep;
  error: unknown;
  uploaded: { file: File; assetRef: string } | null;
  lastSource: ReferenceSource['kind'] | null;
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

/** Owns reference uploads and attaches, reusing a device upload after attach failure. */
export function createReferenceFlow(options: ReferenceFlowOptions) {
  const memberId = options.memberId;
  const state = $state<ReferenceFlowState>({
    step: 'idle',
    error: null,
    uploaded: null,
    lastSource: null,
  });

  function getAssetRef(result: UploadResponse): string | null {
    return result.media.asset_ref ?? null;
  }

  function isBusy(): boolean {
    return state.step === 'uploading' || state.step === 'attaching';
  }

  function finish(session: { active: boolean }): void {
    if (session.active) options.onDone?.();
    else options.onLateDone?.();
  }

  async function send(
    assetRef: string,
    mode: ReferenceFlowMode,
    source: ReferenceSource['kind'],
    session: { active: boolean },
  ): Promise<void> {
    if (session.active) {
      state.step = 'attaching';
      state.lastSource = source;
    }
    try {
      if (mode.kind === 'add')
        await options.mutations.attach({ label: mode.label, asset: assetRef });
      else await options.mutations.replace(mode.referenceId, assetRef);
      if (session.active) {
        state.error = null;
        state.step = 'done';
      }
      finish(session);
    } catch (error) {
      if (session.active) {
        state.step = 'attach_failed';
        state.error = error;
        state.lastSource = source;
      } else {
        options.onLateError?.(error);
      }
    }
  }

  async function submit(source: ReferenceSource, mode: ReferenceFlowMode): Promise<void> {
    if (isBusy()) return;
    const session = options.session.capture();
    const sourceSnapshot: ReferenceSource =
      source.kind === 'device'
        ? { kind: 'device', file: source.file }
        : { kind: 'library', assetRef: source.assetRef };
    const modeSnapshot: ReferenceFlowMode = { ...mode };
    if (session.active) state.error = null;

    if (sourceSnapshot.kind === 'library') {
      await send(sourceSnapshot.assetRef, modeSnapshot, 'library', session);
      return;
    }

    let assetRef: string;
    if (state.uploaded?.file === sourceSnapshot.file) {
      assetRef = state.uploaded.assetRef;
    } else {
      if (session.active) {
        state.uploaded = null;
        state.lastSource = 'device';
        state.step = 'uploading';
      }
      try {
        const uploaded = await options.mutations.upload(
          sourceSnapshot.file,
          new AbortController().signal,
        );
        assetRef = getAssetRef(uploaded) ?? '';
        if (!assetRef) throw new Error('cast_upload_missing_asset');
        if (session.active) state.uploaded = { file: sourceSnapshot.file, assetRef };
      } catch (error) {
        if (session.active) {
          state.error = error;
          state.step = 'upload_failed';
          state.uploaded = null;
          state.lastSource = 'device';
        } else {
          options.onLateError?.(error);
        }
        return;
      }
    }
    await send(assetRef, modeSnapshot, 'device', session);
  }

  function reset(): void {
    if (isBusy()) return;
    state.step = 'idle';
    state.error = null;
    state.uploaded = null;
    state.lastSource = null;
  }

  return {
    memberId,
    state,
    get busy() {
      return isBusy();
    },
    submit,
    reset,
  };
}
