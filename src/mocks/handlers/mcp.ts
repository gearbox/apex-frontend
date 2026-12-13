import { http, HttpResponse } from 'msw';
import type {
  McpAuthorizationRequest,
  McpConnection,
  McpDecisionOut,
} from '$lib/queries/mcpConnect';
import { MOCK_BASE_URL as BASE } from '../config';

const defaultRequestId = 'request_id_1234567890';
const client = {
  name: 'Claude Code',
  verified: false,
  verified_name: null,
  redirect: { kind: 'loopback' as const, host: '127.0.0.1' },
};

const readyRequest: McpAuthorizationRequest = {
  request_id: defaultRequestId,
  client,
  scopes: ['studio:read'],
  expires_at: '2026-12-13T13:00:00Z',
};

const defaultConnections: McpConnection[] = [
  {
    grant_id: '0198f3a2-0000-4000-8000-000000000001',
    client: {
      name: 'Claude',
      verified: true,
      verified_name: 'Claude',
      redirect: { kind: 'web', host: 'claude.ai' },
    },
    scopes: ['studio:read'],
    connected_at: '2026-12-12T10:33:00Z',
    last_used_at: '2026-12-12T12:34:00Z',
  },
  {
    grant_id: '0198f3a2-0000-4000-8000-000000000002',
    client,
    scopes: ['studio:read'],
    connected_at: '2026-12-11T10:33:00Z',
    last_used_at: '2026-12-11T12:34:00Z',
  },
];

type DecisionStatus = 200 | 401 | 404 | 428;
type DisconnectStatus = 204 | 404;
let available = true;
let requestExpired = false;
let decisionStatus: DecisionStatus = 200;
let connections: McpConnection[] = [...defaultConnections];
let disconnectStatus: DisconnectStatus = 204;

export function resetMcpMockStore(): void {
  available = true;
  requestExpired = false;
  decisionStatus = 200;
  connections = [...defaultConnections];
  disconnectStatus = 204;
}

export function setMcpMockState(options: {
  available?: boolean;
  requestExpired?: boolean;
  decisionStatus?: DecisionStatus;
  connections?: McpConnection[];
  disconnectStatus?: DisconnectStatus;
}): void {
  if (options.available !== undefined) available = options.available;
  if (options.requestExpired !== undefined) requestExpired = options.requestExpired;
  if (options.decisionStatus !== undefined) decisionStatus = options.decisionStatus;
  if (options.connections !== undefined) connections = [...options.connections];
  if (options.disconnectStatus !== undefined) disconnectStatus = options.disconnectStatus;
}

function errorResponse(code: string, status: number) {
  return HttpResponse.json({ error: code, message: code, status_code: status }, { status });
}

export const mcpHandlers = [
  http.get(`${BASE}/v1/mcp/authorization-requests/:requestId`, ({ params }) => {
    if (!available) return errorResponse('not_found', 404);
    if (requestExpired || params.requestId !== defaultRequestId)
      return errorResponse('mcp_request_not_found', 404);
    return HttpResponse.json(readyRequest);
  }),
  http.post(
    `${BASE}/v1/mcp/authorization-requests/:requestId/decision`,
    async ({ request, params }) => {
      if (!available) return errorResponse('not_found', 404);
      if (requestExpired || params.requestId !== defaultRequestId)
        return errorResponse('mcp_request_not_found', 404);
      const body = (await request.json()) as { decision?: string };
      if (body.decision !== 'approve' && body.decision !== 'deny')
        return errorResponse('bad_request', 400);
      if (decisionStatus === 401) return errorResponse('unauthorized', 401);
      if (decisionStatus === 404) return errorResponse('mcp_request_not_found', 404);
      if (decisionStatus === 428) return errorResponse('legal_acceptance_required', 428);
      const result: McpDecisionOut = {
        redirect_to: `http://127.0.0.1:43123/callback?decision=${body.decision}`,
      };
      return HttpResponse.json(result);
    },
  ),
  http.get(`${BASE}/v1/mcp/connections`, () => {
    if (!available) return errorResponse('not_found', 404);
    return HttpResponse.json(connections);
  }),
  http.delete(`${BASE}/v1/mcp/connections/:grantId`, ({ params }) => {
    if (!available) return errorResponse('not_found', 404);
    if (disconnectStatus === 404) {
      connections = connections.filter((connection) => connection.grant_id !== params.grantId);
      return errorResponse('mcp_connection_not_found', 404);
    }
    connections = connections.filter((connection) => connection.grant_id !== params.grantId);
    return new HttpResponse(null, { status: 204 });
  }),
];
