import type { ArtworkOwner } from './artwork';
import type { SessionTracker } from '$lib/utils/sessionTracker';

type ArtworkFlowStep = 'pick' | 'crop' | 'uploading' | 'saving' | 'done' | 'error';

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
  uploadedRef: string | null;
  uploadCount: number;
}

interface ArtworkFlowOptions {
  owner: ArtworkOwner;
  mutations: ArtworkFlowMutations;
  session: SessionTracker;
  onDone?: (owner: ArtworkOwner) => void;
  onLateDone?: (owner: ArtworkOwner) => void;
  onLateError?: (error: unknown) => void;
}

function snapshotOwner(owner: ArtworkOwner): ArtworkOwner {
  return owner.kind === 'track' ? { ...owner } : { ...owner };
}

/** Owns one sheet's upload → artwork PUT, keeping a successful upload for PUT-only retries. */
export function createArtworkFlow(options: ArtworkFlowOptions) {
  const owner = snapshotOwner(options.owner);
  const state = $state<ArtworkFlowState>({
    step: 'pick',
    error: null,
    uploadedRef: null,
    uploadCount: 0,
  });

  async function save(file: File): Promise<void> {
    if (state.step === 'uploading' || state.step === 'saving') return;
    const session = options.session.capture();
    state.error = null;
    state.uploadedRef = null;
    try {
      state.step = 'uploading';
      const result = await options.mutations.upload(file);
      state.uploadCount += 1;
      const ref = result.media.asset_ref ?? result.asset_ref;
      if (!ref) throw new Error('upload_missing_asset_ref');
      state.uploadedRef = ref;
      state.step = 'saving';
      await options.mutations.setArtwork(owner, ref);
      state.step = 'done';
      if (session.active) options.onDone?.(owner);
      else options.onLateDone?.(owner);
    } catch (error) {
      state.error = error;
      state.step = 'error';
      if (!session.active) options.onLateError?.(error);
      throw error;
    }
  }

  async function retry(): Promise<void> {
    if (!state.uploadedRef || state.step === 'uploading' || state.step === 'saving') return;
    const ref = state.uploadedRef;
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
      if (!session.active) options.onLateError?.(error);
      throw error;
    }
  }

  async function useExisting(assetRef: string): Promise<void> {
    if (state.step === 'uploading' || state.step === 'saving') return;
    const session = options.session.capture();
    state.error = null;
    state.step = 'saving';
    try {
      await options.mutations.setArtwork(owner, assetRef);
      state.step = 'done';
      if (session.active) options.onDone?.(owner);
      else options.onLateDone?.(owner);
    } catch (error) {
      state.error = error;
      state.step = 'error';
      if (!session.active) options.onLateError?.(error);
      throw error;
    }
  }

  function showCrop(): void {
    if (state.step !== 'uploading' && state.step !== 'saving') state.step = 'crop';
  }

  function backToPick(): void {
    if (state.step !== 'uploading' && state.step !== 'saving') {
      state.step = 'pick';
      state.error = null;
    }
  }

  return { owner, state, save, retry, useExisting, showCrop, backToPick };
}
