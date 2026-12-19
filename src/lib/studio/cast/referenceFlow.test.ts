import { describe, expect, it, vi } from 'vitest';
import { createReferenceFlow } from './referenceFlow.svelte';
import { createSessionTracker } from '$lib/utils/sessionTracker';

function deviceFile(name = 'reference.jpg') {
  return new File(['image'], name, { type: 'image/jpeg' });
}

describe('cast reference flow', () => {
  it('reuses the uploaded file and submits the current label', async () => {
    const upload = vi.fn(async () => ({ media: { asset_ref: 'upload:once' } }) as never);
    const attach = vi.fn().mockRejectedValueOnce(new Error('duplicate')).mockResolvedValueOnce({});
    const file = deviceFile();
    const flow = createReferenceFlow({
      memberId: 'member-a',
      session: createSessionTracker(),
      mutations: { upload, attach, replace: vi.fn(async () => ({})) },
    });

    await flow.submit({ kind: 'device', file }, { kind: 'add', label: 'Face' });
    expect(flow.state.step).toBe('attach_failed');
    expect(flow.state.uploaded).toEqual({ file, assetRef: 'upload:once' });
    expect(flow.state.lastSource).toBe('device');

    await flow.submit({ kind: 'device', file }, { kind: 'add', label: 'Hair' });

    expect(upload).toHaveBeenCalledOnce();
    expect(attach.mock.calls).toEqual([
      [{ label: 'Face', asset: 'upload:once' }],
      [{ label: 'Hair', asset: 'upload:once' }],
    ]);
    expect(flow.state.step).toBe('done');
  });

  it('reuses a device upload when replacing after an attach failure', async () => {
    const upload = vi.fn(async () => ({ media: { asset_ref: 'upload:replace' } }) as never);
    const replace = vi
      .fn()
      .mockRejectedValueOnce(new Error('ineligible'))
      .mockResolvedValueOnce({});
    const file = deviceFile();
    const flow = createReferenceFlow({
      memberId: 'member-a',
      session: createSessionTracker(),
      mutations: { upload, attach: vi.fn(async () => ({})), replace },
    });
    const mode = { kind: 'replace' as const, referenceId: 'reference-a' };

    await flow.submit({ kind: 'device', file }, mode);
    expect(flow.state.step).toBe('attach_failed');
    await flow.submit({ kind: 'device', file }, mode);

    expect(upload).toHaveBeenCalledOnce();
    expect(replace).toHaveBeenNthCalledWith(1, 'reference-a', 'upload:replace');
    expect(replace).toHaveBeenNthCalledWith(2, 'reference-a', 'upload:replace');
  });

  it('does not touch the retained device upload for library sources', async () => {
    const upload = vi.fn(async () => ({ media: { asset_ref: 'upload:device' } }) as never);
    const attach = vi.fn().mockRejectedValueOnce(new Error('device attach failed'));
    const file = deviceFile();
    const flow = createReferenceFlow({
      memberId: 'member-a',
      session: createSessionTracker(),
      mutations: { upload, attach, replace: vi.fn(async () => ({})) },
    });

    await flow.submit({ kind: 'device', file }, { kind: 'add', label: 'Face' });
    const uploaded = flow.state.uploaded;
    await flow.submit(
      { kind: 'library', assetRef: 'upload:library' },
      { kind: 'add', label: 'Profile' },
    );

    expect(flow.state.uploaded).toBe(uploaded);
    expect(flow.state.lastSource).toBe('library');
    expect(upload).toHaveBeenCalledOnce();
  });

  it('marks upload failures separately and retries by uploading again', async () => {
    const upload = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ media: { asset_ref: 'upload:retried' } } as never);
    const attach = vi.fn(async () => ({}));
    const flow = createReferenceFlow({
      memberId: 'member-a',
      session: createSessionTracker(),
      mutations: { upload, attach, replace: vi.fn(async () => ({})) },
    });
    const source = { kind: 'device' as const, file: deviceFile() };
    const mode = { kind: 'add' as const, label: 'Face' };

    await flow.submit(source, mode);
    expect(flow.state.step).toBe('upload_failed');
    expect(flow.state.uploaded).toBeNull();
    await flow.submit(source, mode);

    expect(upload).toHaveBeenCalledTimes(2);
    expect(attach).toHaveBeenCalledWith({ label: 'Face', asset: 'upload:retried' });
  });

  it('ignores reset while busy and clears the source after the request settles', async () => {
    let resolveAttach!: () => void;
    const attach = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveAttach = resolve;
        }),
    );
    const file = deviceFile();
    const flow = createReferenceFlow({
      memberId: 'member-a',
      session: createSessionTracker(),
      mutations: {
        upload: vi.fn(async () => ({ media: { asset_ref: 'upload:busy' } }) as never),
        attach,
        replace: vi.fn(async () => ({})),
      },
    });
    const submitted = flow.submit({ kind: 'device', file }, { kind: 'add', label: 'Face' });
    await vi.waitFor(() => expect(flow.state.step).toBe('attaching'));
    flow.reset();
    expect(flow.state.uploaded?.file).toBe(file);
    resolveAttach();
    await submitted;
    flow.reset();
    expect(flow.state).toMatchObject({
      step: 'idle',
      error: null,
      uploaded: null,
      lastSource: null,
    });
  });

  it('only calls late-result callbacks after the sheet session ends', async () => {
    let resolveAttach!: () => void;
    const onDone = vi.fn();
    const onLateDone = vi.fn();
    const onLateError = vi.fn();
    const session = createSessionTracker();
    const flow = createReferenceFlow({
      memberId: 'member-a',
      session,
      mutations: {
        upload: vi.fn(async () => ({ media: { asset_ref: 'upload:late' } }) as never),
        attach: vi.fn(
          () =>
            new Promise<void>((resolve) => {
              resolveAttach = resolve;
            }),
        ),
        replace: vi.fn(async () => ({})),
      },
      onDone,
      onLateDone,
      onLateError,
    });

    const submitted = flow.submit(
      { kind: 'device', file: deviceFile() },
      { kind: 'add', label: 'Face' },
    );
    await vi.waitFor(() => expect(flow.state.step).toBe('attaching'));
    session.invalidate();
    resolveAttach();
    await submitted;

    expect(onDone).not.toHaveBeenCalled();
    expect(onLateDone).toHaveBeenCalledOnce();
    expect(onLateError).not.toHaveBeenCalled();
  });
});
