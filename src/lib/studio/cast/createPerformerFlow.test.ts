import { describe, expect, it, vi } from 'vitest';
import { createPerformerFlow } from './createPerformerFlow.svelte';
import { createSessionTracker } from '$lib/utils/sessionTracker';
import { makeCastMember } from '../../../mocks/factories/studio';

describe('create performer flow', () => {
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
    expect(link).toHaveBeenLastCalledWith(member.id);
    expect(flow.state.step).toBe('done');
  });
});
