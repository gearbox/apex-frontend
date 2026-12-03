import type { SunoImportBody, SunoImportResponse } from '$lib/queries/sunoLink';
import type { components } from '$lib/api/types';
import { sunoRetryable } from '$lib/integrations/sunoErrors';

type SunoKeepBody = components['schemas']['SunoSongKeepRequest'];

export type SunoDownloadPhase =
  'idle' | 'importing' | 'waiting' | 'needs_credit' | 'failed' | 'done';
export type SunoDownloadRequest =
  | {
      kind: 'import';
      trackTitle: string;
      song: { id: string; title: string; imageUrl: string | null; durationMs: number };
      documents: 'import' | 'current' | 'none';
      timing: boolean;
      makeCurrent: boolean;
    }
  | {
      kind: 'keep';
      trackTitle: string;
      song: { id: string; title: string; imageUrl: string | null; durationMs: number | null };
      generationId: string;
      timing: boolean;
      makeCurrent: boolean;
    };
export interface SunoDownloadDeps {
  importSong(body: SunoImportBody): Promise<SunoImportResponse>;
  keepSong(songVersionId: string, body: SunoKeepBody): Promise<SunoImportResponse>;
  setCurrent(audioId: string): Promise<unknown>;
  wait(ms: number, signal: AbortSignal): Promise<void>;
}
export interface SunoDownloadOutcome {
  response: SunoImportResponse;
  currentError: unknown | null;
}
export const SUNO_PROCESSING_MAX_RESENDS = 6;

function errorField(error: unknown, field: string): unknown {
  return typeof error === 'object' && error !== null ? Reflect.get(error, field) : undefined;
}

export class SunoDownloadFlow {
  phase = $state<SunoDownloadPhase>('idle');
  request = $state<SunoDownloadRequest | null>(null);
  error = $state<unknown>(null);
  retryAt = $state<number | null>(null);
  creditsRemaining = $state<number | null>(null);
  outcome = $state<SunoDownloadOutcome | null>(null);
  private body: SunoImportBody | SunoKeepBody | null = null;
  private waitController: AbortController | null = null;
  private confirmed = false;

  get busy(): boolean {
    return this.phase === 'importing' || this.phase === 'waiting';
  }
  get locked(): boolean {
    return this.busy || this.phase === 'needs_credit';
  }

  async start(
    request: SunoDownloadRequest,
    deps: SunoDownloadDeps,
  ): Promise<SunoDownloadOutcome | null> {
    if (this.locked) throw new Error('A Suno download is already in progress for this track');
    const snapshot: SunoDownloadRequest =
      request.kind === 'import'
        ? {
            ...request,
            song: { ...request.song },
            ...(request.documents === 'none' ? { timing: false } : {}),
          }
        : { ...request, song: { ...request.song } };
    this.request = snapshot;
    this.body =
      snapshot.kind === 'import'
        ? ({
            song_id: snapshot.song.id,
            documents: snapshot.documents,
            ...(snapshot.documents === 'none' ? {} : { timing: snapshot.timing }),
          } as SunoImportBody)
        : ({ timing: snapshot.timing } as SunoKeepBody);
    this.confirmed = false;
    this.error = null;
    this.creditsRemaining = null;
    this.outcome = null;
    return this.run(deps);
  }

  async confirmCredit(deps: SunoDownloadDeps): Promise<SunoDownloadOutcome | null> {
    if (this.phase !== 'needs_credit' || !this.body) return null;
    this.confirmed = true;
    this.body = { ...this.body, confirm_download_credit: true };
    this.creditsRemaining = null;
    return this.run(deps);
  }

  declineCredit(): void {
    if (this.phase === 'needs_credit') this.reset();
  }

  async retry(deps: SunoDownloadDeps): Promise<SunoDownloadOutcome | null> {
    if (this.phase !== 'failed' || !this.body || !sunoRetryable(this.error)) return null;
    this.error = null;
    return this.run(deps);
  }

  stopWaiting(): void {
    if (this.phase === 'needs_credit') this.reset();
    else if (this.phase === 'waiting') this.waitController?.abort();
  }

  reset(): void {
    if (this.busy) return;
    this.phase = 'idle';
    this.request = null;
    this.body = null;
    this.error = null;
    this.retryAt = null;
    this.creditsRemaining = null;
    this.outcome = null;
    this.confirmed = false;
  }

  private async run(deps: SunoDownloadDeps): Promise<SunoDownloadOutcome | null> {
    if (!this.body || !this.request) return null;
    let resends = 0;
    for (;;) {
      this.phase = 'importing';
      try {
        const response =
          this.request.kind === 'import'
            ? await deps.importSong(this.body as SunoImportBody)
            : await deps.keepSong(this.request.song.id, this.body as SunoKeepBody);
        let currentError: unknown | null = null;
        if (response.status === 201 && this.request.makeCurrent) {
          try {
            await deps.setCurrent(response.result.audio.id);
          } catch (error) {
            currentError = error;
          }
        }
        this.outcome = { response, currentError };
        this.phase = 'done';
        return this.outcome;
      } catch (error) {
        const code = errorField(error, 'error');
        if (code === 'suno_download_requires_credit' && !this.confirmed) {
          const remaining = errorField(errorField(error, 'detail'), 'download_credits_remaining');
          this.creditsRemaining = typeof remaining === 'number' ? remaining : null;
          this.phase = 'needs_credit';
          return null;
        }
        if (code !== 'suno_processing') {
          this.error = error;
          this.phase = 'failed';
          return null;
        }
        if (resends >= SUNO_PROCESSING_MAX_RESENDS) {
          this.error = { error: 'suno_processing_timeout' };
          this.phase = 'failed';
          return null;
        }
        const retryAfter = errorField(error, 'retry_after_seconds');
        const seconds =
          typeof retryAfter === 'number' && Number.isFinite(retryAfter)
            ? Math.max(1, Math.min(60, retryAfter))
            : 10;
        const controller = new AbortController();
        this.waitController = controller;
        this.phase = 'waiting';
        this.retryAt = Date.now() + seconds * 1000;
        try {
          await deps.wait(seconds * 1000, controller.signal);
          if (controller.signal.aborted) throw new DOMException('Stopped', 'AbortError');
        } catch (waitError) {
          this.error =
            controller.signal.aborted ||
            (waitError instanceof Error && waitError.name === 'AbortError')
              ? { error: 'suno_import_stopped' }
              : waitError;
          this.phase = 'failed';
          return null;
        } finally {
          this.retryAt = null;
          if (this.waitController === controller) this.waitController = null;
        }
        resends++;
      }
    }
  }
}

// Identity registry; not rendered state.
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const flows = new Map<string, SunoDownloadFlow>();
export function getSunoDownloadFlow(userId: string, trackId: string): SunoDownloadFlow {
  const key = `${userId}:${trackId}`;
  let flow = flows.get(key);
  if (!flow) {
    flow = new SunoDownloadFlow();
    flows.set(key, flow);
  }
  return flow;
}
export function clearSunoDownloadFlowsForUser(userId: string): void {
  for (const [key, flow] of flows) {
    if (!key.startsWith(`${userId}:`)) continue;
    flow.stopWaiting();
    flows.delete(key);
  }
}
export function clearAllSunoDownloadFlowsForTesting(): void {
  for (const flow of flows.values()) flow.stopWaiting();
  flows.clear();
}
