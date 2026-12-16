import type { ArtworkOwner } from './artwork';
import type { SelectionToken } from './artworkSelection';
import type { SessionTracker } from '$lib/utils/sessionTracker';

type ArtworkFlowStep =
  'pick' | 'crop' | 'preparing' | 'uploading' | 'saving' | 'importing' | 'done' | 'error';
type ArtworkFlowOrigin = 'crop' | 'pick' | 'suno';

interface ArtworkUploadResult {
  asset_ref?: string | null;
  media: { asset_ref?: string | null };
}

interface ArtworkFlowMutations {
  upload: (file: File) => Promise<ArtworkUploadResult>;
  setArtwork: (owner: ArtworkOwner, assetRef: string) => Promise<unknown>;
  importSunoCover: (
    owner: Extract<ArtworkOwner, { kind: 'track' }>,
    audioId: string,
  ) => Promise<unknown>;
}

interface ArtworkFlowState {
  step: ArtworkFlowStep;
  error: unknown;
  origin: ArtworkFlowOrigin;
  lastAttempt: { assetRef: string; uploaded: boolean } | null;
  uploadCount: number;
  importingAudioId: string | null;
}

interface ArtworkFlowOptions {
  owner: ArtworkOwner;
  mutations: ArtworkFlowMutations;
  session: SessionTracker;
  onDone?: (owner: ArtworkOwner) => void;
  onLateDone?: (owner: ArtworkOwner) => void;
  onLateError?: (error: unknown, owner: ArtworkOwner, origin: ArtworkFlowOrigin) => void;
}

function isBusy(step: ArtworkFlowStep): boolean {
  return step === 'preparing' || step === 'uploading' || step === 'saving' || step === 'importing';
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
    importingAudioId: null,
  });

  async function save(
    prepare: (signal: AbortSignal) => Promise<File>,
    selection: SelectionToken,
  ): Promise<void> {
    if (isBusy(state.step)) return;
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
      if (!session.active) options.onLateError?.(error, owner, state.origin);
      throw error;
    }
  }

  async function retry(): Promise<void> {
    if (state.step !== 'error' || !state.lastAttempt) return;
    const origin = state.origin === 'crop' ? 'crop' : 'pick';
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
      if (!session.active) options.onLateError?.(error, owner, origin);
      throw error;
    }
  }

  async function useExisting(assetRef: string): Promise<void> {
    if (isBusy(state.step)) return;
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
      if (!session.active) options.onLateError?.(error, owner, 'pick');
      throw error;
    }
  }

  async function importFromSuno(audioId: string): Promise<void> {
    if (owner.kind !== 'track') throw new Error('suno_cover_requires_track_owner');
    if (isBusy(state.step)) return;
    const session = options.session.capture();
    state.origin = 'suno';
    state.step = 'importing';
    state.importingAudioId = audioId;
    state.error = null;
    state.lastAttempt = null;
    try {
      await options.mutations.importSunoCover(owner, audioId);
      state.step = 'done';
      if (session.active) options.onDone?.(owner);
      else options.onLateDone?.(owner);
    } catch (error) {
      state.error = error;
      state.step = 'error';
      if (!session.active) options.onLateError?.(error, owner, 'suno');
      throw error;
    } finally {
      state.importingAudioId = null;
    }
  }

  function showCrop(): void {
    if (!isBusy(state.step)) {
      state.step = 'crop';
      state.origin = 'crop';
      state.error = null;
      state.lastAttempt = null;
    }
  }

  function clearAttempt(): void {
    if (isBusy(state.step)) return;
    state.lastAttempt = null;
    state.error = null;
  }

  function backToPick(): void {
    if (!isBusy(state.step)) {
      state.step = 'pick';
      state.error = null;
      state.origin = 'pick';
      state.lastAttempt = null;
    }
  }

  return {
    owner,
    state,
    get busy() {
      return isBusy(state.step);
    },
    save,
    retry,
    useExisting,
    importFromSuno,
    showCrop,
    backToPick,
    clearAttempt,
  };
}
