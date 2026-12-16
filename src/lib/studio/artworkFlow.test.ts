import { describe, expect, it, vi } from 'vitest';
import { createArtworkFlow } from './artworkFlow.svelte';
import { createSessionTracker } from '$lib/utils/sessionTracker';

const owner = { kind: 'track' as const, projectId: 'project-a', trackId: 'track-a' };
function file(): File {
  return new File(['image'], 'artwork-1000x1000.jpg', { type: 'image/jpeg' });
}

describe('artwork upload flow', () => {
  it('uses the same device File, then attaches the returned library ref', async () => {
    const source = file();
    const upload = vi.fn().mockResolvedValue({ media: { asset_ref: 'asset-a' } });
    const setArtwork = vi.fn().mockResolvedValue({});
    const flow = createArtworkFlow({
      owner,
      session: createSessionTracker(),
      mutations: { upload, setArtwork },
    });
    flow.showCrop();
    await flow.save(source);
    expect(upload).toHaveBeenCalledWith(source);
    expect(upload.mock.calls[0][0]).toBe(source);
    expect(setArtwork).toHaveBeenCalledWith(owner, 'asset-a');
    expect(flow.state).toMatchObject({
      step: 'done',
      lastAttempt: { assetRef: 'asset-a', uploaded: true },
      uploadCount: 1,
    });
  });

  it('retry reuses the successful upload when the artwork PUT fails', async () => {
    const upload = vi.fn().mockResolvedValue({ media: { asset_ref: 'asset-a' } });
    const setArtwork = vi.fn().mockRejectedValueOnce(new Error('put failed')).mockResolvedValue({});
    const flow = createArtworkFlow({
      owner,
      session: createSessionTracker(),
      mutations: { upload, setArtwork },
    });
    await expect(flow.save(file())).rejects.toThrow('put failed');
    expect(flow.state).toMatchObject({
      step: 'error',
      lastAttempt: { assetRef: 'asset-a', uploaded: true },
      uploadCount: 1,
    });
    await flow.retry();
    expect(upload).toHaveBeenCalledOnce();
    expect(setArtwork.mock.calls).toEqual([
      [owner, 'asset-a'],
      [owner, 'asset-a'],
    ]);
  });

  it('retry after a different library pick re-sends that pick', async () => {
    const upload = vi.fn().mockResolvedValue({ media: { asset_ref: 'asset-a' } });
    const setArtwork = vi
      .fn()
      .mockRejectedValueOnce(new Error('A failed'))
      .mockRejectedValueOnce(new Error('B failed'))
      .mockResolvedValueOnce({});
    const flow = createArtworkFlow({
      owner,
      session: createSessionTracker(),
      mutations: { upload, setArtwork },
    });

    await expect(flow.save(file())).rejects.toThrow('A failed');
    await expect(flow.useExisting('asset-b')).rejects.toThrow('B failed');
    expect(flow.state.lastAttempt).toEqual({ assetRef: 'asset-b', uploaded: false });
    await flow.retry();

    expect(setArtwork.mock.calls).toEqual([
      [owner, 'asset-a'],
      [owner, 'asset-b'],
      [owner, 'asset-b'],
    ]);
    expect(upload).toHaveBeenCalledOnce();
  });

  it('retry is ignored unless the last attempt failed', async () => {
    const upload = vi.fn().mockResolvedValue({ media: { asset_ref: 'asset-a' } });
    const setArtwork = vi.fn().mockResolvedValue({});
    const flow = createArtworkFlow({
      owner,
      session: createSessionTracker(),
      mutations: { upload, setArtwork },
    });

    await flow.save(file());
    await flow.retry();
    expect(setArtwork).toHaveBeenCalledOnce();
    expect(flow.state.step).toBe('done');
  });

  it('late completion keeps its owner snapshot and reports only through the late callback', async () => {
    let finish!: (value: { media: { asset_ref: string } }) => void;
    const upload = vi.fn(
      () =>
        new Promise<{ media: { asset_ref: string } }>((resolve) => {
          finish = resolve;
        }),
    );
    const onDone = vi.fn();
    const onLateDone = vi.fn();
    const sessions = createSessionTracker();
    const flow = createArtworkFlow({
      owner,
      session: sessions,
      mutations: { upload, setArtwork: vi.fn().mockResolvedValue({}) },
      onDone,
      onLateDone,
    });
    const saving = flow.save(file());
    sessions.invalidate();
    finish({ media: { asset_ref: 'asset-a' } });
    await saving;
    expect(onDone).not.toHaveBeenCalled();
    expect(onLateDone).toHaveBeenCalledWith(owner);
    expect(flow.owner).toEqual(owner);
  });
});
