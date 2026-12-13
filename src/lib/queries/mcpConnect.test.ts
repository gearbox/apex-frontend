import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { ApiRequestError } from '$lib/api/errors';
import {
  mcpConnectionsQueryOptions,
  mcpAuthorizationRequestQueryOptions,
  mcpDisconnectMutationOptions,
  mcpKeys,
} from './mcpConnect';
import { resetMcpMockStore, setMcpMockState } from '../../mocks/handlers/mcp';

const requestId = 'request_id_1234567890';
const connectionId = '0198f3a2-0000-4000-8000-000000000001';

afterEach(resetMcpMockStore);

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
