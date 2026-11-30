import type { UploadResponse } from '$lib/api/upload';
import type { components } from '$lib/api/types';
import type { TrackAudio } from '$lib/queries/studioTrackAudio';

export type AddAudioPhase =
  'idle' | 'uploading' | 'attaching' | 'setting_current' | 'attach_failed' | 'done';

export interface AddAudioRequest {
  file: File;
  label: string | null;
  link: { planVersionId: string; lyricsVersionId: string | null } | null;
  /** The available link pair captured when the form opened, for an accurate retry display. */
  linkSnapshot?: AddAudioLinkSnapshot | null;
  makeCurrent: boolean;
}

export interface AddAudioLinkSnapshot {
  planVersionId: string;
  lyricsVersionId: string | null;
  planVersionNumber: number | null;
  lyricsVersionNumber: number | null;
}

interface PendingAudioRequest {
  fileName: string;
  label: string | null;
  link: AddAudioRequest['link'];
  makeCurrent: boolean;
}

export interface AddAudioDeps {
  upload(file: File, signal: AbortSignal): Promise<UploadResponse>;
  attach(body: components['schemas']['TrackAudioCreate']): Promise<TrackAudio>;
  setCurrent(audioId: string): Promise<unknown>;
}

function attachBody(
  request: AddAudioRequest,
  assetRef: string,
): components['schemas']['TrackAudioCreate'] {
  return {
    asset: assetRef,
    label: request.label,
    ...(request.link
      ? {
          plan_version_id: request.link.planVersionId,
          lyrics_version_id: request.link.lyricsVersionId,
        }
      : {}),
  };
}

export class AddAudioFlow {
  phase = $state<AddAudioPhase>('idle');
  error = $state<unknown>(null);
  uploadedAssetRef = $state<string | null>(null);
  startedAt = $state<number | null>(null);

  private requestSnapshot = $state<AddAudioRequest | null>(null);
  private abortController: AbortController | null = null;

  get busy(): boolean {
    return (
      this.phase === 'uploading' || this.phase === 'attaching' || this.phase === 'setting_current'
    );
  }

  get pendingRequest(): PendingAudioRequest | null {
    if (this.phase !== 'attach_failed' || !this.requestSnapshot) return null;
    const { file, label, link, makeCurrent } = this.requestSnapshot;
    return { fileName: file.name, label, link: link ? { ...link } : null, makeCurrent };
  }

  get pendingLinkSnapshot(): AddAudioLinkSnapshot | null {
    if (this.phase !== 'attach_failed' || !this.requestSnapshot?.linkSnapshot) return null;
    return { ...this.requestSnapshot.linkSnapshot };
  }

  async submit(request: AddAudioRequest, deps: AddAudioDeps): Promise<TrackAudio | null> {
    if (this.busy) throw new Error('An audio upload is already in progress for this track');
    const snapshot: AddAudioRequest = {
      file: request.file,
      label: request.label?.trim() || null,
      link: request.link ? { ...request.link } : null,
      linkSnapshot: request.linkSnapshot ? { ...request.linkSnapshot } : null,
      makeCurrent: request.makeCurrent,
    };
    this.requestSnapshot = snapshot;
    this.error = null;
    this.uploadedAssetRef = null;
    this.startedAt = Date.now();
    this.phase = 'uploading';
    const controller = new AbortController();
    this.abortController = controller;

    try {
      const uploaded = await deps.upload(snapshot.file, controller.signal);
      if (controller.signal.aborted) {
        this.phase = 'idle';
        this.error = null;
        this.startedAt = null;
        return null;
      }
      const assetRef = uploaded.media.asset_ref;
      if (!assetRef) {
        this.phase = 'idle';
        this.error = new Error('audio_asset_missing');
        this.startedAt = null;
        return null;
      }
      this.uploadedAssetRef = assetRef;
      return await this.attachAndMaybeSetCurrent(snapshot, assetRef, deps);
    } catch (error) {
      if (controller.signal.aborted) {
        this.phase = 'idle';
        this.error = null;
        this.startedAt = null;
        return null;
      }
      this.phase = 'idle';
      this.error = error;
      this.startedAt = null;
      return null;
    } finally {
      if (this.abortController === controller) this.abortController = null;
    }
  }

  async retryAttach(
    deps: AddAudioDeps,
    overrides?: { label: string | null },
  ): Promise<TrackAudio | null> {
    if (this.busy) throw new Error('An audio upload is already in progress for this track');
    if (this.phase !== 'attach_failed' || !this.requestSnapshot || !this.uploadedAssetRef) {
      return null;
    }
    if (overrides) {
      this.requestSnapshot = { ...this.requestSnapshot, label: overrides.label };
    }
    this.error = null;
    this.startedAt = Date.now();
    return this.attachAndMaybeSetCurrent(this.requestSnapshot, this.uploadedAssetRef, deps);
  }

  cancel(): void {
    if (this.phase !== 'uploading') return;
    this.abortController?.abort();
  }

  reset(): void {
    if (this.busy) return;
    this.phase = 'idle';
    this.error = null;
    this.uploadedAssetRef = null;
    this.startedAt = null;
    this.requestSnapshot = null;
  }

  private async attachAndMaybeSetCurrent(
    request: AddAudioRequest,
    assetRef: string,
    deps: AddAudioDeps,
  ): Promise<TrackAudio | null> {
    this.phase = 'attaching';
    let audio: TrackAudio;
    try {
      audio = await deps.attach(attachBody(request, assetRef));
    } catch (error) {
      this.phase = 'attach_failed';
      this.error = error;
      return null;
    }

    this.error = null;
    if (request.makeCurrent) {
      this.phase = 'setting_current';
      try {
        await deps.setCurrent(audio.id);
      } catch (error) {
        // The audio version exists; keep it as a successful result and let the sheet toast.
        this.error = error;
      }
    }
    this.phase = 'done';
    return audio;
  }
}

// This is an identity registry, not rendered state; keep its insertion and lookup stable.
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const flowsByUserAndTrack = new Map<string, AddAudioFlow>();

function flowKey(userId: string, trackId: string): string {
  return `${userId}:${trackId}`;
}

export function getAddAudioFlow(userId: string, trackId: string): AddAudioFlow {
  const key = flowKey(userId, trackId);
  let flow = flowsByUserAndTrack.get(key);
  if (!flow) {
    flow = new AddAudioFlow();
    flowsByUserAndTrack.set(key, flow);
  }
  return flow;
}

export function clearAddAudioFlowsForUser(userId: string): void {
  const prefix = `${userId}:`;
  for (const [key, flow] of flowsByUserAndTrack) {
    if (!key.startsWith(prefix)) continue;
    flow.cancel();
    flow.reset();
    flowsByUserAndTrack.delete(key);
  }
}

export function clearAllAddAudioFlowsForTesting(): void {
  for (const flow of flowsByUserAndTrack.values()) {
    flow.cancel();
    flow.reset();
  }
  flowsByUserAndTrack.clear();
}
