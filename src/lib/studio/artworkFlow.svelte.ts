import type { ArtworkOwner } from './artwork';
import type { SelectionToken } from './artworkSelection';
import type { SessionTracker } from '$lib/utils/sessionTracker';

type ArtworkFlowStep = 'pick' | 'crop' | 'preparing' | 'uploading' | 'saving' | 'done' | 'error';

interface ArtworkUploadResult {
  asset_ref?: string | null;
  media: { asset_ref?: string | null };
}

interface ArtworkFlowMutations {
  upload: (file: File) => Promise<ArtworkUploadResult>;
  setArtwork: (owner: ArtworkOwner, assetRef: string) => Promise<unknown>;
}

interface ArtworkFlowState {
  step: ArtworkFlowStep;
  error: unknown;
  origin: 'crop' | 'pick';
  lastAttempt: { assetRef: string; uploaded: boolean } | null;
  uploadCount: number;
}

interface ArtworkFlowOptions {
  owner: ArtworkOwner;
  mutations: ArtworkFlowMutations;
  session: SessionTracker;
  onDone?: (owner: ArtworkOwner) => void;
  onLateDone?: (owner: ArtworkOwner) => void;
  onLateError?: (error: unknown, owner: ArtworkOwner) => void;
}

function snapshotOwner(owner: ArtworkOwner): ArtworkOwner {
  return { ...owner };
}

/** Owns preparation, upload → artwork PUT, and PUT-only retries for one sheet. */
export function createArtworkFlow(options: ArtworkFlowOptions) {
  const owner = snapshotOwner(options.owner);
  const state = $state<ArtworkFlowState>({
    step: 'pick',
    error: null,
    origin: 'pick',
    lastAttempt: null,
    uploadCount: 0,
  });

  async function save(
    prepare: (signal: AbortSignal) => Promise<File>,
    selection: SelectionToken,
  ): Promise<void> {
    if (state.step === 'preparing' || state.step === 'uploading' || state.step === 'saving') return;
    const session = options.session.capture();
    state.error = null;
    state.origin =
      state.step === 'crop' || (state.step === 'error' && state.origin === 'crop')
        ? 'crop'
        : 'pick';
    state.step = 'preparing';
    let file: File;
    try {
      file = await prepare(selection.signal);
    } catch (error) {
      if (!selection.current || !session.active) {
        state.error = null;
        state.step = 'crop';
        return;
      }
      state.error = error;
      state.step = 'error';
      throw error;
    }
    if (!selection.current || !session.active) {
      state.error = null;
      state.step = 'crop';
      return;
    }

    state.lastAttempt = null;
    try {
      state.step = 'uploading';
      const result = await options.mutations.upload(file);
      state.uploadCount += 1;
      const ref = result.media.asset_ref ?? result.asset_ref;
      if (!ref) throw new Error('upload_missing_asset_ref');
      state.lastAttempt = { assetRef: ref, uploaded: true };
      state.step = 'saving';
      await options.mutations.setArtwork(owner, ref);
      state.step = 'done';
      if (session.active) options.onDone?.(owner);
      else options.onLateDone?.(owner);
    } catch (error) {
      state.error = error;
      state.step = 'error';
      if (!session.active) options.onLateError?.(error, owner);
      throw error;
    }
  }

  async function retry(): Promise<void> {
    if (state.step !== 'error' || !state.lastAttempt) return;
    const ref = state.lastAttempt.assetRef;
    const session = options.session.capture();
    state.error = null;
    state.step = 'saving';
    try {
      await options.mutations.setArtwork(owner, ref);
      state.step = 'done';
      if (session.active) options.onDone?.(owner);
      else options.onLateDone?.(owner);
    } catch (error) {
      state.error = error;
      state.step = 'error';
      if (!session.active) options.onLateError?.(error, owner);
      throw error;
    }
  }

  async function useExisting(assetRef: string): Promise<void> {
    if (state.step === 'preparing' || state.step === 'uploading' || state.step === 'saving') return;
    const session = options.session.capture();
    state.error = null;
    state.origin = 'pick';
    state.lastAttempt = { assetRef, uploaded: false };
    state.step = 'saving';
    try {
      await options.mutations.setArtwork(owner, assetRef);
      state.step = 'done';
      if (session.active) options.onDone?.(owner);
      else options.onLateDone?.(owner);
    } catch (error) {
      state.error = error;
      state.step = 'error';
      if (!session.active) options.onLateError?.(error, owner);
      throw error;
    }
  }

  function showCrop(): void {
    if (state.step !== 'preparing' && state.step !== 'uploading' && state.step !== 'saving') {
      state.step = 'crop';
      state.origin = 'crop';
      state.error = null;
      state.lastAttempt = null;
    }
  }

  function clearAttempt(): void {
    if (state.step === 'preparing' || state.step === 'uploading' || state.step === 'saving') return;
    state.lastAttempt = null;
    state.error = null;
  }

  function backToPick(): void {
    if (state.step !== 'preparing' && state.step !== 'uploading' && state.step !== 'saving') {
      state.step = 'pick';
      state.error = null;
      state.origin = 'pick';
      state.lastAttempt = null;
    }
  }

  return { owner, state, save, retry, useExisting, showCrop, backToPick, clearAttempt };
}
