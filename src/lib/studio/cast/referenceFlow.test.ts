import { describe, expect, it, vi } from 'vitest';
import { createReferenceFlow } from './referenceFlow.svelte';
import { createSessionTracker } from '$lib/utils/sessionTracker';

describe('cast reference flow', () => {
  it('retries a failed attach with the saved asset reference without uploading again', async () => {
    const upload = vi.fn(async () => ({ media: { asset_ref: 'upload:once' } }) as never);
    const attach = vi.fn().mockRejectedValueOnce(new Error('temporary')).mockResolvedValueOnce({});
    const flow = createReferenceFlow({
      memberId: 'member-a',
      session: createSessionTracker(),
      mutations: { upload, attach, replace: vi.fn(async () => ({})) },
    });
    const file = new File(['image'], 'reference.jpg', { type: 'image/jpeg' });
    await flow.submitDevice(file, { kind: 'add', label: 'Face' });
    expect(flow.state.step).toBe('attach_failed');
    expect(flow.state.lastUploadedRef).toBe('upload:once');
    await flow.retryAttach();
    expect(upload).toHaveBeenCalledOnce();
    expect(attach.mock.calls).toEqual([
      [{ label: 'Face', asset: 'upload:once' }],
      [{ label: 'Face', asset: 'upload:once' }],
    ]);
  });
});
