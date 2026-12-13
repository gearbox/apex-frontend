import type { McpClient } from '$lib/queries/mcpConnect';
import { API_BASE_URL } from '$lib/utils/constants';

export interface ClientIdentity {
  title: string;
  verified: boolean;
}

export interface RedirectLabels {
  web: (host: string) => string;
  loopback: () => string;
  app: (scheme: string) => string;
}

export function clientIdentity(client: McpClient, unnamedLabel: string): ClientIdentity {
  return {
    title: client.verified ? (client.verified_name ?? unnamedLabel) : (client.name ?? unnamedLabel),
    verified: client.verified,
  };
}

export function redirectTarget(
  redirect: McpClient['redirect'],
  labels: RedirectLabels,
): { kind: McpClient['redirect']['kind']; label: string } {
  switch (redirect.kind) {
    case 'web':
      return { kind: redirect.kind, label: labels.web(redirect.host) };
    case 'loopback':
      return { kind: redirect.kind, label: labels.loopback() };
    case 'app':
      return { kind: redirect.kind, label: labels.app(redirect.host) };
  }
}

export function scopeDescriptions(
  scopes: string[],
  studioReadDescription: string,
): { scope: string; description: string }[] {
  return scopes.map((scope) => ({
    scope,
    description: scope === 'studio:read' ? studioReadDescription : scope,
  }));
}

export function mcpServerUrl(): string {
  return `${API_BASE_URL.replace(/\/+$/, '')}/mcp`;
}

export type ConsentQuery =
  | { kind: 'request'; id: string }
  | {
      kind: 'error';
      code: 'invalid_client' | 'invalid_redirect_uri' | 'invalid_request' | 'unknown';
    }
  | { kind: 'missing' };

export function parseConsentQuery(url: URL): ConsentQuery {
  const error = url.searchParams.get('error');
  if (error !== null) {
    return {
      kind: 'error',
      code: ['invalid_client', 'invalid_redirect_uri', 'invalid_request'].includes(error)
        ? (error as 'invalid_client' | 'invalid_redirect_uri' | 'invalid_request')
        : 'unknown',
    };
  }
  const id = url.searchParams.get('request');
  return id && /^[A-Za-z0-9_-]{16,128}$/.test(id) ? { kind: 'request', id } : { kind: 'missing' };
}

export function handOffDecision(
  id: string,
  _redirectTo: string,
  currentHref: string,
): 'navigate' | 'ignore' {
  try {
    const current = parseConsentQuery(new URL(currentHref));
    return current.kind === 'request' && current.id === id ? 'navigate' : 'ignore';
  } catch {
    return 'ignore';
  }
}
