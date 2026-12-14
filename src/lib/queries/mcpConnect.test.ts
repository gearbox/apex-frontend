import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { ApiRequestError } from '$lib/api/errors';
import {
  mcpConnectionsQueryOptions,
  mcpAuthorizationRequestQueryOptions,
  mcpDecisionMutationOptions,
  mcpDisconnectMutationOptions,
  mcpKeys,
  type McpAuthorizationRequest,
  type McpDecisionVariables,
} from './mcpConnect';
import { resetMcpMockStore, setMcpMockState } from '../../mocks/handlers/mcp';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../mocks/config';

const requestId = 'request_id_1234567890';
const connectionId = '0198f3a2-0000-4000-8000-000000000001';
const authorizationRequest: McpAuthorizationRequest = {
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

let originalLocationDescriptor: PropertyDescriptor | undefined;

afterEach(() => {
  resetMcpMockStore();
  if (originalLocationDescriptor) {
    Object.defineProperty(window, 'location', originalLocationDescriptor);
    originalLocationDescriptor = undefined;
  }
});

describe('MCP query options', () => {
  it('C10 keeps single-use request data forever and never refetches it on focus', () => {
    const options = mcpAuthorizationRequestQueryOptions(requestId);
    expect(options.staleTime).toBe(Infinity);
    expect(options.refetchOnWindowFocus).toBe(false);
    expect(
      options.retry(
        0,
        new ApiRequestError({ error: 'bad_request', message: '', status_code: 400 }),
      ),
    ).toBe(false);
    expect(options.retry(0, new Error('offline'))).toBe(true);
    expect(options.retry(1, new Error('offline'))).toBe(false);
  });

  it('returns expired only for mcp_request_not_found and throws when MCP is off', async () => {
    setMcpMockState({ requestExpired: true });
    expect(await mcpAuthorizationRequestQueryOptions(requestId).queryFn()).toBe('expired');
    setMcpMockState({ available: false });
    await expect(mcpAuthorizationRequestQueryOptions(requestId).queryFn()).rejects.toMatchObject({
      name: 'McpUnavailableError',
    });
  });

  it('R2 hand-off survives an options swap and leaves redirect_to out of mutation data', async () => {
    let release!: () => void;
    let started!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const startedPromise = new Promise<void>((resolve) => (started = resolve));
    const redirectTo = 'http://127.0.0.1:43123/callback?decision=approve';
    server.use(
      http.post(`${BASE}/v1/mcp/authorization-requests/:requestId/decision`, async () => {
        started();
        await gate;
        return HttpResponse.json({ redirect_to: redirectTo });
      }),
    );
    originalLocationDescriptor = Object.getOwnPropertyDescriptor(window, 'location');
    const assign = vi.fn();
    Object.defineProperty(window, 'location', {
      value: {
        assign,
        href: `http://localhost/connect/authorize?request=${requestId}`,
      },
      configurable: true,
    });

    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const initialOptions = mcpDecisionMutationOptions(requestId, client);
    const mutation = client.getMutationCache().build(client, initialOptions);
    const variables: McpDecisionVariables = { decision: 'approve', request: authorizationRequest };
    const execution = mutation.execute(variables);
    await startedPromise;

    mutation.setOptions(mcpDecisionMutationOptions(requestId, client));
    release();
    await execution;

    expect(assign).toHaveBeenCalledOnce();
    expect(assign).toHaveBeenCalledWith(redirectTo);
    expect(mutation.state.data).toBeUndefined();
    client.clear();
  });

  it('treats a plain 404 not_found as the MCP-off signal for connections', async () => {
    setMcpMockState({ available: false });
    expect(await mcpConnectionsQueryOptions().queryFn()).toBeNull();
  });

  it('merges optimistic removal and restores only the failed row at its index', async () => {
    const client = new QueryClient();
    const options = mcpDisconnectMutationOptions(client);
    const first = { grant_id: connectionId, client: { name: 'one' } } as never;
    const second = { grant_id: 'second', client: { name: 'two' } } as never;
    client.setQueryData(mcpKeys.connections(), [first, second]);
    const context = await options.onMutate(connectionId);
    expect(client.getQueryData(mcpKeys.connections())).toEqual([second]);
    const concurrent = { grant_id: 'concurrent', client: { name: 'three' } } as never;
    client.setQueryData(mcpKeys.connections(), (items: never[] = []) => [...items, concurrent]);
    options.onError(new Error('offline'), connectionId, context);
    expect(client.getQueryData(mcpKeys.connections())).toEqual([first, second, concurrent]);
    client.clear();
  });

  it('C14 shares disconnect scope, removes quick requests in order, and invalidates after the last settles', async () => {
    const client = new QueryClient();
    const options = mcpDisconnectMutationOptions(client);
    expect(options.scope).toEqual({ id: 'mcp-connections' });
    const first = { grant_id: 'first' } as never;
    const second = { grant_id: 'second' } as never;
    client.setQueryData(mcpKeys.connections(), [first, second]);
    await options.onMutate('first');
    await options.onMutate('second');
    expect(client.getQueryData(mcpKeys.connections())).toEqual([]);

    const invalidate = vi.spyOn(client, 'invalidateQueries').mockResolvedValue(undefined);
    vi.spyOn(client, 'isMutating').mockReturnValueOnce(2).mockReturnValueOnce(1);
    options.onSettled();
    expect(invalidate).not.toHaveBeenCalled();
    options.onSettled();
    expect(invalidate).toHaveBeenCalledTimes(1);
    client.clear();
  });
});
