import type { QueryClient } from '@tanstack/svelte-query';
import { mcpKeys, type McpDecisionVariables } from './mcpConnect';

export type McpDecisionStatus = 'idle' | 'pending' | 'success' | 'error';

export interface McpDecisionStateSnapshot {
  status: McpDecisionStatus;
  error: unknown;
  variables: McpDecisionVariables;
}

export interface McpDecisionState {
  readonly latest: McpDecisionStateSnapshot | null;
}

function getLatestDecision(
  queryClient: QueryClient,
  requestId: string,
): McpDecisionStateSnapshot | null {
  const mutation = queryClient
    .getMutationCache()
    .findAll({ mutationKey: mcpKeys.decision(requestId), exact: true })
    .filter((item) => item.state.variables !== undefined)
    .at(-1);
  return mutation
    ? {
        status: mutation.state.status,
        error: mutation.state.error,
        variables: mutation.state.variables as McpDecisionVariables,
      }
    : null;
}

export function createDecisionState(queryClient: QueryClient, requestId: string): McpDecisionState {
  let latest = $state(getLatestDecision(queryClient, requestId));

  $effect(() => {
    const mutationCache = queryClient.getMutationCache();
    const update = () => (latest = getLatestDecision(queryClient, requestId));
    update();
    return mutationCache.subscribe(update);
  });

  return {
    get latest() {
      return latest;
    },
  };
}
