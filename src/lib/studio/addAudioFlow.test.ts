import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeTrackAudio } from '../../mocks/factories/studio';
import { makeAudioMediaObject } from '../../mocks/factories/media';
import {
  AddAudioFlow,
  type AddAudioPhase,
  clearAddAudioFlowsForUser,
  clearAllAddAudioFlowsForTesting,
  getAddAudioFlow,
  type AddAudioDeps,
  type AddAudioRequest,
} from './addAudioFlow.svelte';

function request(): AddAudioRequest {
  return {
    file: new File(['audio'], 'demo.mp3', { type: 'audio/mpeg' }),
    label: '  Studio take  ',
    link: { planVersionId: 'plan-3', lyricsVersionId: null },
    linkSnapshot: {
      planVersionId: 'plan-3',
      lyricsVersionId: null,
      planVersionNumber: 3,
      lyricsVersionNumber: null,
    },
    makeCurrent: true,
  };
}

function dependencies(overrides: Partial<AddAudioDeps> = {}): AddAudioDeps {
  return {
    upload: vi.fn(async () => ({
      id: 'upload-1',
      filename: 'demo.mp3',
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 86400000).toISOString(),
      media: makeAudioMediaObject('upload-1'),
    })),
    attach: vi.fn(async () => makeTrackAudio({ id: 'audio-1' })),
    setCurrent: vi.fn(async () => undefined),
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

beforeEach(clearAllAddAudioFlowsForTesting);

describe('AddAudioFlow', () => {
  it('pendingRequest is null outside attach_failed and mirrors the snapshot inside it', async () => {
    const flow = new AddAudioFlow();
    const deps = dependencies({
      attach: vi
        .fn()
        .mockRejectedValueOnce(new Error('temporary attach error'))
        .mockResolvedValue(makeTrackAudio({ id: 'audio-1' })),
    });

    expect(flow.pendingRequest).toBeNull();
    await expect(flow.submit(request(), deps)).resolves.toBeNull();
    expect(flow.pendingRequest).toEqual({
      fileName: 'demo.mp3',
      label: 'Studio take',
      link: { planVersionId: 'plan-3', lyricsVersionId: null },
      makeCurrent: true,
    });
    expect(flow.pendingLinkSnapshot).toEqual({
      planVersionId: 'plan-3',
      lyricsVersionId: null,
      planVersionNumber: 3,
      lyricsVersionNumber: null,
    });

    await expect(flow.retryAttach(deps)).resolves.toMatchObject({ id: 'audio-1' });
    expect(flow.pendingRequest).toBeNull();
    expect(flow.pendingLinkSnapshot).toBeNull();
  });

  it('a label override updates pendingRequest when the retry fails', async () => {
    const flow = new AddAudioFlow();
    const deps = dependencies({
      attach: vi
        .fn()
        .mockRejectedValueOnce(new Error('first label rejected'))
        .mockRejectedValueOnce(new Error('second label rejected')),
    });

    await expect(flow.submit(request(), deps)).resolves.toBeNull();
    expect(flow.pendingRequest?.label).toBe('Studio take');
    await expect(flow.retryAttach(deps, { label: 'Revised take' })).resolves.toBeNull();

    expect(flow.phase).toBe('attach_failed');
    expect(flow.pendingRequest).toEqual({
      fileName: 'demo.mp3',
      label: 'Revised take',
      link: { planVersionId: 'plan-3', lyricsVersionId: null },
      makeCurrent: true,
    });
  });

  it('retry without overrides resends the snapshot unchanged', async () => {
    const flow = new AddAudioFlow();
    const bodyCalls: unknown[] = [];
    const deps = dependencies({
      attach: vi.fn(async (body) => {
        bodyCalls.push(body);
        if (bodyCalls.length === 1) throw new Error('temporary attach error');
        return makeTrackAudio({ id: 'audio-1' });
      }),
    });
    await expect(flow.submit(request(), deps)).resolves.toBeNull();
    expect(flow.phase).toBe('attach_failed');
    expect(flow.uploadedAssetRef).toBe('upload:upload-1');
    expect(deps.upload).toHaveBeenCalledTimes(1);
    expect(bodyCalls).toEqual([
      {
        asset: 'upload:upload-1',
        label: 'Studio take',
        plan_version_id: 'plan-3',
        lyrics_version_id: null,
      },
    ]);

    await expect(flow.retryAttach(deps)).resolves.toMatchObject({ id: 'audio-1' });
    expect(bodyCalls).toHaveLength(2);
    expect(bodyCalls[1]).toEqual(bodyCalls[0]);
    expect(deps.upload).toHaveBeenCalledTimes(1);
    expect(deps.setCurrent).toHaveBeenCalledWith('audio-1');
    const finalPhase: AddAudioPhase = flow.phase;
    expect(finalPhase).toBe('done');
  });

  it('retry with a corrected label sends only the new label', async () => {
    const flow = new AddAudioFlow();
    const bodyCalls: unknown[] = [];
    const deps = dependencies({
      attach: vi.fn(async (body) => {
        bodyCalls.push(body);
        if (bodyCalls.length === 1) throw new Error('label rejected');
        return makeTrackAudio({ id: 'audio-2' });
      }),
    });

    await expect(flow.submit(request(), deps)).resolves.toBeNull();
    await expect(flow.retryAttach(deps, { label: 'Revised take' })).resolves.toMatchObject({
      id: 'audio-2',
    });

    expect(bodyCalls[1]).toEqual({
      ...(bodyCalls[0] as Record<string, unknown>),
      label: 'Revised take',
    });
    expect(bodyCalls[1]).toMatchObject({
      plan_version_id: 'plan-3',
      lyrics_version_id: null,
    });
    expect(deps.upload).toHaveBeenCalledOnce();
    expect(deps.setCurrent).toHaveBeenCalledWith('audio-2');
  });

  it('keeps the flow alive when its sheet closes and only Cancel aborts during upload', async () => {
    const flow = new AddAudioFlow();
    const upload = deferred<Awaited<ReturnType<AddAudioDeps['upload']>>>();
    let signal: AbortSignal | undefined;
    const deps = dependencies({
      upload: vi.fn((_file, passedSignal) => {
        signal = passedSignal;
        return upload.promise;
      }),
    });
    const pending = flow.submit(request(), deps);
    // Unmounting the sheet has no callback into this page-owned flow.
    expect(signal?.aborted).toBe(false);
    flow.cancel();
    expect(signal?.aborted).toBe(true);
    flow.cancel();
    upload.reject(new DOMException('Aborted', 'AbortError'));
    await expect(pending).resolves.toBeNull();
    expect(flow.phase).toBe('idle');
  });

  it('does not cancel once upload has advanced to attach and keeps set-current failures as done', async () => {
    const flow = new AddAudioFlow();
    const attach = deferred<ReturnType<typeof makeTrackAudio>>();
    const deps = dependencies({
      attach: vi.fn(() => attach.promise),
      setCurrent: vi.fn(async () => {
        throw new Error('set-current failed');
      }),
    });
    const pending = flow.submit(request(), deps);
    await vi.waitFor(() => expect(flow.phase).toBe('attaching'));
    flow.cancel();
    attach.resolve(makeTrackAudio({ id: 'audio-2' }));
    await expect(pending).resolves.toMatchObject({ id: 'audio-2' });
    expect(flow.phase).toBe('done');
    expect(flow.error).toBeInstanceOf(Error);
  });

  it('reset after done clears phase, error and the asset ref', async () => {
    const flow = new AddAudioFlow();
    const deps = dependencies({
      setCurrent: vi.fn(async () => {
        throw new Error('set-current failed');
      }),
    });

    await expect(flow.submit(request(), deps)).resolves.toMatchObject({ id: 'audio-1' });
    expect(flow.phase).toBe('done');
    expect(flow.error).toBeInstanceOf(Error);
    expect(flow.uploadedAssetRef).toBe('upload:upload-1');

    flow.reset();

    expect(flow.phase).toBe('idle');
    expect(flow.error).toBeNull();
    expect(flow.uploadedAssetRef).toBeNull();
  });

  it('clears only the signed-out user’s flow identities', () => {
    const userA = getAddAudioFlow('user-a', 'track-a');
    const userB = getAddAudioFlow('user-b', 'track-a');
    userA.phase = 'attach_failed';
    clearAddAudioFlowsForUser('user-a');
    expect(getAddAudioFlow('user-a', 'track-a')).not.toBe(userA);
    expect(getAddAudioFlow('user-b', 'track-a')).toBe(userB);
  });
});
