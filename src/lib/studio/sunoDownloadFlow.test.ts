import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SunoDownloadFlow,
  SUNO_PROCESSING_MAX_RESENDS,
  clearAllSunoDownloadFlowsForTesting,
  clearSunoDownloadFlowsForUser,
  getSunoDownloadFlow,
} from './sunoDownloadFlow.svelte';
import type {
  SunoDownloadDeps,
  SunoDownloadPhase,
  SunoDownloadRequest,
} from './sunoDownloadFlow.svelte';
import type { SunoImportResponse } from '$lib/queries/sunoLink';

const request: SunoDownloadRequest = {
  kind: 'import',
  trackTitle: 'Track',
  song: { id: 'song', title: 'Song', imageUrl: null, durationMs: 1000 },
  documents: 'import',
  timing: true,
  makeCurrent: false,
};
const response = { status: 201, result: { audio: { id: 'audio' } } } as SunoImportResponse;
afterEach(clearAllSunoDownloadFlowsForTesting);
function deps(importSong: SunoDownloadDeps['importSong']): SunoDownloadDeps {
  return {
    importSong,
    keepSong: vi.fn(),
    setCurrent: vi.fn(),
    wait: vi.fn().mockResolvedValue(undefined),
  };
}

describe('SunoDownloadFlow', () => {
  it('sign-out clears only the departing user’s flows', () => {
    const departing = getSunoDownloadFlow('user-a', 'track');
    const other = getSunoDownloadFlow('user-b', 'track');
    clearSunoDownloadFlowsForUser('user-a');
    expect(getSunoDownloadFlow('user-a', 'track')).not.toBe(departing);
    expect(getSunoDownloadFlow('user-b', 'track')).toBe(other);
  });
  it('resends reuse the snapshot body, adding credit only after confirmation', async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce({
        error: 'suno_download_requires_credit',
        detail: { download_credits_remaining: 4 },
      })
      .mockRejectedValueOnce({ error: 'suno_processing', retry_after_seconds: 2 })
      .mockResolvedValue(response);
    const flow = new SunoDownloadFlow();
    const initial: SunoDownloadPhase = flow.phase;
    expect(initial).toBe('idle');
    const api = deps(send);
    expect(await flow.start(request, api)).toBeNull();
    expect(flow.phase).toBe('needs_credit');
    expect(flow.creditsRemaining).toBe(4);
    expect(send.mock.calls[0][0]).toEqual({ song_id: 'song', documents: 'import', timing: true });
    await flow.confirmCredit(api);
    expect(send.mock.calls[1][0]).toEqual({
      song_id: 'song',
      documents: 'import',
      timing: true,
      confirm_download_credit: true,
    });
    expect(send.mock.calls[2][0]).toBe(send.mock.calls[1][0]);
    expect(api.wait).toHaveBeenCalledWith(2000, expect.any(AbortSignal));
    expect(flow.phase).toBe('done');
  });
  it('keeps a generated song with only timing, and adds credit approval after confirmation', async () => {
    const keepSong = vi
      .fn()
      .mockRejectedValueOnce({
        error: 'suno_download_requires_credit',
        detail: { download_credits_remaining: 3 },
      })
      .mockResolvedValue(response);
    const api = deps(vi.fn());
    api.keepSong = keepSong;
    const flow = new SunoDownloadFlow();
    const keepRequest: SunoDownloadRequest = {
      kind: 'keep',
      trackTitle: 'Track',
      song: { id: 'generated-song', title: 'Generated song', imageUrl: null, durationMs: 180_000 },
      generationId: 'generation',
      timing: true,
      makeCurrent: false,
    };
    expect(await flow.start(keepRequest, api)).toBeNull();
    expect(flow.phase).toBe('needs_credit');
    expect(api.importSong).not.toHaveBeenCalled();
    expect(keepSong.mock.calls[0]).toEqual(['generated-song', { timing: true }]);
    await flow.confirmCredit(api);
    expect(keepSong.mock.calls[1]).toEqual([
      'generated-song',
      { timing: true, confirm_download_credit: true },
    ]);
    expect(flow.phase).toBe('done');
  });
  it('does not resend a second credit request', async () => {
    const send = vi.fn().mockRejectedValue({ error: 'suno_download_requires_credit' });
    const flow = new SunoDownloadFlow();
    const api = deps(send);
    await flow.start(request, api);
    await flow.confirmCredit(api);
    expect(flow.phase).toBe('failed');
    expect(send).toHaveBeenCalledTimes(2);
    expect(await flow.retry(api)).toBeNull();
  });
  it('limits processing resends and restarts the budget on retry', async () => {
    const send = vi.fn().mockRejectedValue({ error: 'suno_processing', retry_after_seconds: 100 });
    const flow = new SunoDownloadFlow();
    const api = deps(send);
    await flow.start(request, api);
    expect(send).toHaveBeenCalledTimes(SUNO_PROCESSING_MAX_RESENDS + 1);
    expect(api.wait).toHaveBeenCalledWith(60000, expect.any(AbortSignal));
    expect(flow.error).toEqual({ error: 'suno_processing_timeout' });
    await flow.retry(api);
    expect(send).toHaveBeenCalledTimes(2 * (SUNO_PROCESSING_MAX_RESENDS + 1));
  });
  it.each([
    [undefined, 10000],
    [0, 1000],
    [120, 60000],
  ])('clamps processing retry delay %s to %i ms', async (retryAfter, expected) => {
    const send = vi
      .fn()
      .mockRejectedValueOnce({ error: 'suno_processing', retry_after_seconds: retryAfter })
      .mockResolvedValue(response);
    const api = deps(send);
    await new SunoDownloadFlow().start(request, api);
    expect(api.wait).toHaveBeenCalledWith(expected, expect.any(AbortSignal));
  });
  it('does not make a replayed version current', async () => {
    const api = deps(vi.fn().mockResolvedValue({ ...response, status: 200 }));
    await new SunoDownloadFlow().start({ ...request, makeCurrent: true }, api);
    expect(api.setCurrent).not.toHaveBeenCalled();
  });
  it('keeps a successful version when making it current fails', async () => {
    const flow = new SunoDownloadFlow();
    const api = deps(vi.fn().mockResolvedValue(response));
    api.setCurrent = vi.fn().mockRejectedValue(new Error('current failed'));
    const outcome = await flow.start({ ...request, makeCurrent: true }, api);
    expect(outcome?.response).toEqual(response);
    expect(outcome?.currentError).toBeInstanceOf(Error);
    expect(api.setCurrent).toHaveBeenCalledWith('audio');
  });
  it('locks while importing and never cancels a request in flight', async () => {
    let resolve!: (value: SunoImportResponse) => void;
    const pending = new Promise<SunoImportResponse>((done) => {
      resolve = done;
    });
    const send = vi.fn().mockReturnValue(pending);
    const flow = new SunoDownloadFlow();
    const api = deps(send);
    const started = flow.start(request, api);
    expect(flow.locked).toBe(true);
    await expect(flow.start(request, api)).rejects.toThrow();
    flow.stopWaiting();
    expect(flow.phase).toBe('importing');
    resolve(response);
    await started;
    expect(flow.phase).toBe('done');
  });

  it('stops only the wait and keeps the request retryable', async () => {
    const flow = new SunoDownloadFlow();
    const send = vi.fn().mockRejectedValue({ error: 'suno_processing' });
    const api = deps(send);
    api.wait = vi.fn(
      (_ms, signal) =>
        new Promise<void>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('Stopped', 'AbortError')));
        }),
    );
    const started = flow.start(request, api);
    await vi.waitFor(() => expect(flow.phase).toBe('waiting'));
    flow.stopWaiting();
    await started;
    expect(flow.phase).toBe('failed');
    expect(flow.error).toEqual({ error: 'suno_import_stopped' });
    expect(send).toHaveBeenCalledTimes(1);
  });
});
