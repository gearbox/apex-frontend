import { describe, expect, it } from 'vitest';
import type { McpClient } from '$lib/queries/mcpConnect';
import { API_BASE_URL } from '$lib/utils/constants';
import {
  clientIdentity,
  handOffDecision,
  mcpServerUrl,
  parseConsentQuery,
  redirectTarget,
  scopeDescriptions,
} from './mcpConnect';

const client = (value: Partial<McpClient> = {}): McpClient => ({
  name: 'Untrusted app',
  verified: false,
  verified_name: null,
  redirect: { kind: 'web', host: 'app.example.test' },
  ...value,
});

describe('MCP consent helpers', () => {
  it('C1 parses valid requests, every known error and unknown errors', () => {
    expect(
      parseConsentQuery(
        new URL('https://example.test/connect/authorize?request=abcDEF_0123456789'),
      ),
    ).toEqual({ kind: 'request', id: 'abcDEF_0123456789' });
    for (const code of ['invalid_client', 'invalid_redirect_uri', 'invalid_request'] as const) {
      expect(parseConsentQuery(new URL(`https://example.test/?error=${code}`))).toEqual({
        kind: 'error',
        code,
      });
    }
    expect(parseConsentQuery(new URL('https://example.test/?error=future_error'))).toEqual({
      kind: 'error',
      code: 'unknown',
    });
  });

  it('C1 treats missing and malformed request ids as missing', () => {
    for (const query of [
      '',
      '?request=short',
      `?request=${'x'.repeat(129)}`,
      '?request=invalid.id',
    ]) {
      expect(parseConsentQuery(new URL(`https://example.test/${query}`))).toEqual({
        kind: 'missing',
      });
    }
  });

  it('C2 uses verified identity and keeps untrusted client names as plain text values', () => {
    expect(
      clientIdentity(
        client({ verified: true, verified_name: 'Claude', name: 'Attacker name' }),
        'Unnamed app',
      ),
    ).toEqual({ title: 'Claude', verified: true });
    const maliciousName = '<img onerror=alert(1)> owned name';
    expect(clientIdentity(client({ name: maliciousName }), 'Unnamed app')).toEqual({
      title: maliciousName,
      verified: false,
    });
    expect(clientIdentity(client({ name: null }), 'Unnamed app')).toEqual({
      title: 'Unnamed app',
      verified: false,
    });
  });

  it('C3 describes web, loopback and app redirects', () => {
    const labels = {
      web: (host: string) => `Return to ${host}`,
      loopback: () => 'Local app',
      app: (scheme: string) => `Device app (${scheme})`,
    };
    expect(redirectTarget({ kind: 'web', host: 'claude.ai' }, labels).label).toBe(
      'Return to claude.ai',
    );
    expect(redirectTarget({ kind: 'loopback', host: '127.0.0.1' }, labels).label).toBe('Local app');
    expect(redirectTarget({ kind: 'app', host: 'myapp:' }, labels).label).toBe(
      'Device app (myapp:)',
    );
  });

  it('describes the known scope and leaves unknown future scopes visible', () => {
    expect(scopeDescriptions(['studio:read', 'future:scope'], 'Read-only access')).toEqual([
      {
        scope: 'studio:read',
        description: 'Read-only access',
      },
      { scope: 'future:scope', description: 'future:scope' },
    ]);
  });

  it('builds the MCP server address from the API base URL', () => {
    expect(mcpServerUrl()).toBe(`${API_BASE_URL.replace(/\/+$/, '')}/mcp`);
  });

  it('hands off a decision only while the same request remains in the URL', () => {
    const redirectTo = 'http://127.0.0.1:43123/callback?secret=value';
    expect(
      handOffDecision(
        'abcDEF_0123456789',
        redirectTo,
        'https://example.test/connect/authorize?request=abcDEF_0123456789',
      ),
    ).toBe('navigate');
    expect(
      handOffDecision(
        'abcDEF_0123456789',
        redirectTo,
        'https://example.test/connect/authorize?request=otherABCDEF_0123',
      ),
    ).toBe('ignore');
    expect(
      handOffDecision('abcDEF_0123456789', redirectTo, 'https://example.test/connect/authorize'),
    ).toBe('ignore');
    expect(
      handOffDecision(
        'abcDEF_0123456789',
        redirectTo,
        'https://example.test/connect/authorize?error=invalid_client',
      ),
    ).toBe('ignore');
  });
});
