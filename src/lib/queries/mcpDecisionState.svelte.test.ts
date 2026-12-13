import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { mcpKeys, type McpAuthorizationRequest, type McpDecisionVariables } from './mcpConnect';
import { createDecisionState } from './mcpDecisionState.svelte';

const requestId = 'request_id_1234567890';
const request: McpAuthorizationRequest = {
  request_id: requestId,
  client: {
    name: 'Claude Code',
    verified: false,
    verified_name: null,
    redirect: { kind: 'loopback', host: '127.0.0.1' },
  },
  scopes: ['studio:read'],
  expires_at: '2026-12-13T13:00:00Z',
};

let dispose: (() => void) | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
});

describe('createDecisionState', () => {
  it('R3 follows pending and success mutations, then reveals the previous mutation after removal', async () => {
    const queryClient = new QueryClient();
    let state!: ReturnType<typeof createDecisionState>;
    dispose = $effect.root(() => {
      state = createDecisionState(queryClient, requestId);
    });
    flushSync();
    expect(state.latest).toBeNull();

    const previousVariables: McpDecisionVariables = { decision: 'approve', request };
    const successMutation = queryClient.getMutationCache().build(queryClient, {
      mutationKey: mcpKeys.decision(requestId),
      retry: 0,
      mutationFn: async (variables: McpDecisionVariables) => variables,
    });
    const successPromise = successMutation.execute(previousVariables);
    flushSync();
    expect(state.latest).toMatchObject({ status: 'pending', variables: previousVariables });
    await successPromise;
    flushSync();
    expect(state.latest).toMatchObject({ status: 'success', variables: previousVariables });

    const failedVariables: McpDecisionVariables = { decision: 'deny', request };
    const failure = new Error('decision failed');
    const failedMutation = queryClient.getMutationCache().build(queryClient, {
      mutationKey: mcpKeys.decision(requestId),
      retry: 0,
      mutationFn: async (_variables: McpDecisionVariables): Promise<void> => {
        throw failure;
      },
    });
    await expect(failedMutation.execute(failedVariables)).rejects.toBe(failure);
    flushSync();
    expect(state.latest).toMatchObject({
      status: 'error',
      error: failure,
      variables: failedVariables,
    });

    queryClient.getMutationCache().remove(failedMutation);
    flushSync();
    expect(state.latest).toMatchObject({ status: 'success', variables: previousVariables });

    queryClient.getMutationCache().remove(successMutation);
    flushSync();
    expect(state.latest).toBeNull();
    queryClient.clear();
  });
});
