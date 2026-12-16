import { describe, expect, it, vi } from 'vitest';
import { createArtworkFlow } from './artworkFlow.svelte';
import { createArtworkSelection } from './artworkSelection';
import { createSessionTracker, type SessionTracker } from '$lib/utils/sessionTracker';

const owner = { kind: 'track' as const, projectId: 'project-a', trackId: 'track-a' };
function file(): File {
  return new File(['image'], 'artwork-1000x1000.jpg', { type: 'image/jpeg' });
}

function token(session: SessionTracker) {
  return createArtworkSelection(session).begin();
}

describe('artwork upload flow', () => {
  it('uses the same device File, then attaches the returned library ref', async () => {
    const source = file();
    const upload = vi.fn().mockResolvedValue({ media: { asset_ref: 'asset-a' } });
    const setArtwork = vi.fn().mockResolvedValue({});
    const session = createSessionTracker();
    const flow = createArtworkFlow({
      owner,
      session,
      mutations: { upload, setArtwork, importSunoCover: vi.fn() },
    });
    flow.showCrop();
    await flow.save(async () => source, token(session));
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
    const session = createSessionTracker();
    const flow = createArtworkFlow({
      owner,
      session,
      mutations: { upload, setArtwork, importSunoCover: vi.fn() },
    });
    await expect(flow.save(async () => file(), token(session))).rejects.toThrow('put failed');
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
    const session = createSessionTracker();
    const flow = createArtworkFlow({
      owner,
      session,
      mutations: { upload, setArtwork, importSunoCover: vi.fn() },
    });

    await expect(flow.save(async () => file(), token(session))).rejects.toThrow('A failed');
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
    const session = createSessionTracker();
    const flow = createArtworkFlow({
      owner,
      session,
      mutations: { upload, setArtwork, importSunoCover: vi.fn() },
    });

    await flow.save(async () => file(), token(session));
    await flow.retry();
    expect(setArtwork).toHaveBeenCalledOnce();
    expect(flow.state.step).toBe('done');
  });

  it('late completion keeps its owner snapshot and reports only through the late callback', async () => {
    let finish!: (value: { media: { asset_ref: string } }) => void;
    let startUpload!: () => void;
    const uploadStarted = new Promise<void>((resolve) => (startUpload = resolve));
    const upload = vi.fn(
      () =>
        new Promise<{ media: { asset_ref: string } }>((resolve) => {
          finish = resolve;
          startUpload();
        }),
    );
    const onDone = vi.fn();
    const onLateDone = vi.fn();
    const sessions = createSessionTracker();
    const flow = createArtworkFlow({
      owner,
      session: sessions,
      mutations: { upload, setArtwork: vi.fn().mockResolvedValue({}), importSunoCover: vi.fn() },
      onDone,
      onLateDone,
    });
    const staticSelection = { signal: new AbortController().signal, current: true };
    const saving = flow.save(async () => file(), staticSelection);
    await uploadStarted;
    expect(upload).toHaveBeenCalledOnce();
    sessions.invalidate();
    finish({ media: { asset_ref: 'asset-a' } });
    await saving;
    expect(onDone).not.toHaveBeenCalled();
    expect(onLateDone).toHaveBeenCalledWith(owner);
    expect(flow.owner).toEqual(owner);
  });

  it('a preparation cancelled before it resolves uploads nothing', async () => {
    let finish!: (value: File) => void;
    const preparation = new Promise<File>((resolve) => (finish = resolve));
    const upload = vi.fn().mockResolvedValue({ media: { asset_ref: 'asset-a' } });
    const onDone = vi.fn();
    const onLateDone = vi.fn();
    const session = createSessionTracker();
    const selection = createArtworkSelection(session);
    const selected = selection.begin();
    const flow = createArtworkFlow({
      owner,
      session,
      mutations: { upload, setArtwork: vi.fn().mockResolvedValue({}), importSunoCover: vi.fn() },
      onDone,
      onLateDone,
    });

    const saving = flow.save(() => preparation, selected);
    expect(flow.state.step).toBe('preparing');
    selection.cancel();
    finish(file());
    await saving;

    expect(upload).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
    expect(onLateDone).not.toHaveBeenCalled();
    expect(flow.state).toMatchObject({ step: 'crop', lastAttempt: null });
  });

  it('the session is captured before preparation', async () => {
    let finish!: (value: File) => void;
    const preparation = new Promise<File>((resolve) => (finish = resolve));
    const session = createSessionTracker();
    const upload = vi.fn().mockResolvedValue({ media: { asset_ref: 'asset-a' } });
    const flow = createArtworkFlow({
      owner,
      session,
      mutations: { upload, setArtwork: vi.fn().mockResolvedValue({}), importSunoCover: vi.fn() },
    });
    const staticSelection = {
      signal: new AbortController().signal,
      current: true,
    };

    const saving = flow.save(() => preparation, staticSelection);
    session.invalidate();
    finish(file());
    await saving;

    expect(upload).not.toHaveBeenCalled();
    expect(flow.state.step).toBe('crop');
  });

  it('save is ignored while preparing', async () => {
    let finish!: (value: File) => void;
    const preparation = new Promise<File>((resolve) => (finish = resolve));
    const session = createSessionTracker();
    const upload = vi.fn().mockResolvedValue({ media: { asset_ref: 'asset-a' } });
    const flow = createArtworkFlow({
      owner,
      session,
      mutations: { upload, setArtwork: vi.fn().mockResolvedValue({}), importSunoCover: vi.fn() },
    });
    const prepare = vi.fn(() => preparation);

    const saving = flow.save(prepare, token(session));
    await flow.save(vi.fn().mockResolvedValue(file()), token(session));
    finish(file());
    await saving;

    expect(prepare).toHaveBeenCalledOnce();
    expect(upload).toHaveBeenCalledOnce();
  });

  it('clearAttempt is ignored while busy', async () => {
    let finishPut!: () => void;
    let startPut!: () => void;
    const putStarted = new Promise<void>((resolve) => (startPut = resolve));
    const pendingPut = new Promise<void>((resolve) => (finishPut = resolve));
    const session = createSessionTracker();
    const upload = vi.fn().mockResolvedValue({ media: { asset_ref: 'asset-a' } });
    const setArtwork = vi.fn(async () => {
      startPut();
      await pendingPut;
    });
    const flow = createArtworkFlow({
      owner,
      session,
      mutations: { upload, setArtwork, importSunoCover: vi.fn() },
    });

    const saving = flow.save(async () => file(), token(session));
    await putStarted;
    expect(flow.state).toMatchObject({
      step: 'saving',
      lastAttempt: { assetRef: 'asset-a', uploaded: true },
    });
    flow.clearAttempt();
    expect(flow.state.lastAttempt).toEqual({ assetRef: 'asset-a', uploaded: true });
    finishPut();
    await saving;
    expect(flow.state.step).toBe('done');
  });

  it('suno import is single-flight and labels only the pending version', async () => {
    let finishImport!: () => void;
    let started!: () => void;
    const pending = new Promise<void>((resolve) => (finishImport = resolve));
    const importStarted = new Promise<void>((resolve) => (started = resolve));
    const importSunoCover = vi.fn(async () => {
      started();
      await pending;
    });
    const session = createSessionTracker();
    const flow = createArtworkFlow({
      owner,
      session,
      mutations: { upload: vi.fn(), setArtwork: vi.fn(), importSunoCover },
    });

    const importing = flow.importFromSuno('audio-v4');
    await importStarted;
    expect(flow.busy).toBe(true);
    expect(flow.state).toMatchObject({ step: 'importing', importingAudioId: 'audio-v4' });
    await flow.importFromSuno('audio-v3');
    expect(importSunoCover).toHaveBeenCalledOnce();
    finishImport();
    await importing;
    expect(flow.busy).toBe(false);
    expect(flow.state).toMatchObject({ step: 'done', importingAudioId: null, lastAttempt: null });
  });

  it('does not offer a PUT retry after a cover refusal', async () => {
    const refusal = new Error('cover refused');
    const importSunoCover = vi.fn().mockRejectedValue(refusal);
    const setArtwork = vi.fn();
    const flow = createArtworkFlow({
      owner,
      session: createSessionTracker(),
      mutations: { upload: vi.fn(), setArtwork, importSunoCover },
    });

    await expect(flow.importFromSuno('audio-v2')).rejects.toBe(refusal);
    expect(flow.state).toMatchObject({ step: 'error', origin: 'suno', lastAttempt: null });
    flow.showCrop();
    expect(flow.state).toMatchObject({ step: 'crop', origin: 'crop', error: null });
    await flow.retry();
    expect(importSunoCover).toHaveBeenCalledOnce();
    expect(setArtwork).not.toHaveBeenCalled();
  });

  it('rejects a project owner', async () => {
    const importSunoCover = vi.fn();
    const flow = createArtworkFlow({
      owner: { kind: 'project', projectId: 'project-a' },
      session: createSessionTracker(),
      mutations: { upload: vi.fn(), setArtwork: vi.fn(), importSunoCover },
    });

    await expect(flow.importFromSuno('audio-v1')).rejects.toThrow(
      'suno_cover_requires_track_owner',
    );
    expect(importSunoCover).not.toHaveBeenCalled();
  });

  it('late suno result only reports through late callbacks', async () => {
    let rejectImport!: (error: Error) => void;
    let started!: () => void;
    const pending = new Promise<never>((_resolve, reject) => (rejectImport = reject));
    const importStarted = new Promise<void>((resolve) => (started = resolve));
    const onLateDone = vi.fn();
    const onLateError = vi.fn();
    const session = createSessionTracker();
    const flow = createArtworkFlow({
      owner,
      session,
      mutations: {
        upload: vi.fn(),
        setArtwork: vi.fn(),
        importSunoCover: vi.fn(async () => {
          started();
          await pending;
        }),
      },
      onLateDone,
      onLateError,
    });

    const importing = flow.importFromSuno('audio-v5');
    await importStarted;
    session.invalidate();
    const refusal = new Error('late refusal');
    rejectImport(refusal);
    await expect(importing).rejects.toBe(refusal);
    expect(onLateDone).not.toHaveBeenCalled();
    expect(onLateError).toHaveBeenCalledWith(refusal, owner, 'suno');
  });
});
