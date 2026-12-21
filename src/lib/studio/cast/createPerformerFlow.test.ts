import { describe, expect, it, vi } from 'vitest';
import { createPerformerFlow } from './createPerformerFlow.svelte';
import { createSessionTracker } from '$lib/utils/sessionTracker';
import { makeCastMember } from '../../../mocks/factories/studio';

describe('create performer flow', () => {
  it('retrying is set only by retryLink', async () => {
    const member = makeCastMember({ id: 'member-retry-state' });
    const firstError = new Error('offline');
    let failFirst!: (error: Error) => void;
    let finishRetry!: () => void;
    let linkCalls = 0;
    const link = vi.fn(
      () =>
        new Promise<void>((resolve, reject) => {
          linkCalls += 1;
          if (linkCalls === 1) failFirst = reject;
          else finishRetry = resolve;
        }),
    );
    const flow = createPerformerFlow({
      artistId: 'artist-a',
      session: createSessionTracker(),
      mutations: { create: vi.fn(async () => member), link },
    });

    const submitted = flow.submit({ name: member.name, appearance: null, description: null });
    await vi.waitFor(() => expect(flow.state.step).toBe('linking'));
    expect(flow.state.retrying).toBe(false);
    failFirst(firstError);
    await submitted;
    expect(flow.state.retrying).toBe(false);
    expect(flow.state.error).toBe(firstError);

    const retried = flow.retryLink();
    await vi.waitFor(() => expect(flow.state.retrying).toBe(true));
    expect(flow.state.error).toBe(firstError);
    finishRetry();
    await retried;
    expect(flow.state.retrying).toBe(false);
    expect(flow.state.error).toBeNull();
  });

  it('retries only the link after creating the member once', async () => {
    const member = makeCastMember({ id: 'member-a' });
    const create = vi.fn(async () => member);
    const link = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(undefined);
    const flow = createPerformerFlow({
      artistId: 'artist-a',
      session: createSessionTracker(),
      mutations: { create, link },
    });
    await flow.submit({ name: member.name, appearance: null, description: null });
    expect(flow.state.step).toBe('link_failed');
    await flow.retryLink();
    expect(create).toHaveBeenCalledOnce();
    expect(link).toHaveBeenCalledTimes(2);
    expect(link).toHaveBeenLastCalledWith('artist-a', member.id);
    expect(flow.state.step).toBe('done');
  });

  it('links the captured artist on the first try and retry', async () => {
    const artistId = 'artist-captured';
    const member = makeCastMember({ id: 'member-captured' });
    const link = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(undefined);
    const flow = createPerformerFlow({
      artistId,
      session: createSessionTracker(),
      mutations: { create: vi.fn(async () => member), link },
    });

    await flow.submit({ name: member.name, appearance: null, description: null });
    expect(link).toHaveBeenCalledWith(artistId, member.id);
    await flow.retryLink();
    expect(link).toHaveBeenNthCalledWith(2, artistId, member.id);
  });

  it.each(['success', 'failure'] as const)('left page: toast only (%s)', async (result) => {
    const member = makeCastMember({ id: `cast-late-${result}` });
    const session = createSessionTracker();
    const onDone = vi.fn();
    const onLateDone = vi.fn();
    const onError = vi.fn();
    const onLateError = vi.fn();
    let finishLink!: () => void;
    let failLink!: (error: Error) => void;
    const link = vi.fn(
      () =>
        new Promise<void>((resolve, reject) => {
          finishLink = resolve;
          failLink = reject;
        }),
    );
    const flow = createPerformerFlow({
      artistId: 'artist-a',
      session,
      mutations: { create: vi.fn(async () => member), link },
      onDone,
      onLateDone,
      onError,
      onLateError,
    });

    const submitted = flow.submit({ name: member.name, appearance: null, description: null });
    await vi.waitFor(() => expect(flow.state.step).toBe('linking'));
    session.invalidate();
    if (result === 'success') finishLink();
    else failLink(new Error('offline'));
    await submitted;

    expect(onDone).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(onLateDone).toHaveBeenCalledTimes(result === 'success' ? 1 : 0);
    expect(onLateError).toHaveBeenCalledTimes(result === 'failure' ? 1 : 0);
  });
});
