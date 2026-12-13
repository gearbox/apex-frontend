import type { QueryClient } from '@tanstack/svelte-query';
import apiClient from '$lib/api/client';
import { ApiRequestError, throwApiError } from '$lib/api/errors';
import type { components } from '$lib/api/types';
import { handOffDecision } from '$lib/integrations/mcpConnect';

export type McpAuthorizationRequest = components['schemas']['McpAuthorizationRequestOut'];
export type McpConnection = components['schemas']['McpConnectionOut'];
export type McpClient = components['schemas']['McpClientOut'];
export type McpDecision = components['schemas']['McpDecisionIn']['decision'];
export type McpDecisionOut = components['schemas']['McpDecisionOut'];
export interface McpDecisionVariables {
  decision: McpDecision;
  request: McpAuthorizationRequest;
}

export const mcpKeys = {
  all: ['mcp'] as const,
  request: (id: string) => [...mcpKeys.all, 'request', id] as const,
  decision: (id: string) => [...mcpKeys.all, 'decision', id] as const,
  connections: () => [...mcpKeys.all, 'connections'] as const,
};

export const mcpMutationScopes = {
  decision: (id: string) => ({ id: `mcp-decision:${id}` }),
  connections: () => ({ id: 'mcp-connections' }),
};

export class McpUnavailableError extends Error {
  constructor() {
    super('MCP is unavailable');
    this.name = 'McpUnavailableError';
  }
}

function isErrorCode(error: unknown, code: string): boolean {
  return typeof error === 'object' && error !== null && 'error' in error && error.error === code;
}

function retryMcpQuery(count: number, error: unknown): boolean {
  if (error instanceof McpUnavailableError) return false;
  if (error instanceof ApiRequestError && error.status_code >= 400 && error.status_code < 500)
    return false;
  return count < 1;
}

export function mcpAuthorizationRequestQueryOptions(id: string) {
  return {
    queryKey: mcpKeys.request(id),
    queryFn: async (): Promise<McpAuthorizationRequest | 'expired'> => {
      const { data, error, response } = (await apiClient.GET(
        '/v1/mcp/authorization-requests/{request_id}',
        { params: { path: { request_id: id } } },
      )) as { data?: McpAuthorizationRequest; error?: unknown; response: Response };
      if (error) {
        if (response.status === 404 && isErrorCode(error, 'mcp_request_not_found'))
          return 'expired';
        if (response.status === 404 && isErrorCode(error, 'not_found'))
          throw new McpUnavailableError();
        throwApiError(
          error,
          'Could not load MCP authorization request',
          response.status,
          response.headers,
        );
      }
      if (!data)
        throwApiError(
          error,
          'Could not load MCP authorization request',
          response.status,
          response.headers,
        );
      return data;
    },
    retry: retryMcpQuery,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  };
}

export function mcpDecisionMutationOptions(id: string, queryClient: QueryClient) {
  let redirectTo: string | null = null;
  return {
    mutationKey: mcpKeys.decision(id),
    scope: mcpMutationScopes.decision(id),
    retry: 0,
    mutationFn: async ({ decision }: McpDecisionVariables): Promise<void> => {
      const { data, error, response } = (await apiClient.POST(
        '/v1/mcp/authorization-requests/{request_id}/decision',
        { params: { path: { request_id: id } }, body: { decision } },
      )) as { data?: McpDecisionOut; error?: unknown; response: Response };
      if (error || !data)
        throwApiError(
          error,
          'Could not decide MCP authorization request',
          response.status,
          response.headers,
        );
      redirectTo = data.redirect_to;
    },
    onSuccess: () => {
      const target = redirectTo;
      redirectTo = null;
      try {
        if (
          target &&
          typeof window !== 'undefined' &&
          handOffDecision(id, target, window.location.href) === 'navigate'
        ) {
          window.location.assign(target);
        }
      } finally {
        queryClient.removeQueries({ queryKey: mcpKeys.request(id) });
      }
    },
  };
}

export function mcpConnectionsQueryOptions() {
  return {
    queryKey: mcpKeys.connections(),
    queryFn: async (): Promise<McpConnection[] | null> => {
      const { data, error, response } = (await apiClient.GET('/v1/mcp/connections')) as {
        data?: McpConnection[];
        error?: unknown;
        response: Response;
      };
      if (error) {
        if (response.status === 404 && isErrorCode(error, 'not_found')) return null;
        throwApiError(error, 'Could not load connected apps', response.status, response.headers);
      }
      if (!data)
        throwApiError(error, 'Could not load connected apps', response.status, response.headers);
      return data;
    },
    retry: retryMcpQuery,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  };
}

export function mcpDisconnectMutationOptions(queryClient: QueryClient) {
  const queryKey = mcpKeys.connections();
  const mutationKey = queryKey;
  return {
    mutationKey,
    scope: mcpMutationScopes.connections(),
    retry: 0,
    mutationFn: async (grantId: string): Promise<void> => {
      const { error, response } = (await apiClient.DELETE('/v1/mcp/connections/{grant_id}', {
        params: { path: { grant_id: grantId } },
      })) as { error?: unknown; response: Response };
      if (error) {
        if (response.status === 404 && isErrorCode(error, 'mcp_connection_not_found')) return;
        throwApiError(error, 'Could not disconnect app', response.status, response.headers);
      }
    },
    onMutate: async (grantId: string) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<McpConnection[] | null>(queryKey);
      const index = Array.isArray(previous)
        ? previous.findIndex((connection) => connection.grant_id === grantId)
        : -1;
      const item = index >= 0 && Array.isArray(previous) ? previous[index] : undefined;
      queryClient.setQueryData<McpConnection[] | null>(queryKey, (current) =>
        Array.isArray(current)
          ? current.filter((connection) => connection.grant_id !== grantId)
          : current,
      );
      return { item, index };
    },
    onError: (
      error: unknown,
      _grantId: string,
      context?: { item?: McpConnection; index: number },
    ) => {
      if (
        error instanceof ApiRequestError &&
        error.status_code === 404 &&
        error.error === 'mcp_connection_not_found'
      )
        return;
      if (!context?.item) return;
      queryClient.setQueryData<McpConnection[] | null>(queryKey, (current) => {
        if (
          !Array.isArray(current) ||
          current.some((connection) => connection.grant_id === context.item?.grant_id)
        )
          return current;
        const restored = [...current];
        restored.splice(Math.max(0, Math.min(context.index, restored.length)), 0, context.item);
        return restored;
      });
    },
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey }) <= 1)
        void queryClient.invalidateQueries({ queryKey });
    },
  };
}
