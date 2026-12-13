import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { http, HttpResponse } from 'msw';
import { get } from 'svelte/store';
import { server } from '../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../mocks/config';
import QueryHarness from '../../../tests/QueryHarness.svelte';
import type { Component } from 'svelte';
import { setAuthStatus, setUser } from '$lib/stores/auth';
import { mcpKeys } from '$lib/queries/mcpConnect';
import { toasts } from '$lib/stores/toasts';
import { resetMcpMockStore, setMcpMockState } from '../../../mocks/handlers/mcp';
import KeyedConsentHarness from '../../../tests/KeyedConsentHarness.svelte';

const silentRefreshMock = vi.hoisted(() => vi.fn());
vi.mock('$lib/api/auth', () => ({ silentRefresh: silentRefreshMock }));

import ConsentRequestCard from './ConsentRequestCard.svelte';

const requestId = 'request_id_1234567890';
const redirectTo = 'http://127.0.0.1:43123/callback?decision=approve';

function mountCard() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(QueryHarness, {
    props: {
      component: ConsentRequestCard as Component<object>,
      componentProps: { requestId },
      client,
    },
  });
  return client;
}

beforeEach(() => {
  resetMcpMockStore();
  setAuthStatus('authenticated');
  setUser({
    id: 'user-1',
    email: 'person@example.test',
    display_name: 'Person',
    role: 'user',
    subscription_tier: 'free',
    email_verified: true,
    has_password: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    age_verified: true,
  });
  silentRefreshMock.mockResolvedValue({ ok: false, reason: 'network' });
  Object.defineProperty(window, 'location', {
    value: { assign: vi.fn(), href: '', pathname: '/connect/authorize' },
    writable: true,
    configurable: true,
  });
});

afterEach(() => {
  cleanup();
  resetMcpMockStore();
  vi.restoreAllMocks();
});

describe('MCP consent decision', () => {
  it('C2 renders a malicious app name literally as text', async () => {
    const maliciousName = '<img onerror=alert(1)> owned app';
    server.use(
      http.get(`${BASE}/v1/mcp/authorization-requests/:requestId`, () =>
        HttpResponse.json({
          request_id: requestId,
          client: {
            name: maliciousName,
            verified: false,
            verified_name: null,
            redirect: { kind: 'loopback', host: '127.0.0.1' },
          },
          scopes: ['studio:read'],
          expires_at: '2026-12-13T13:00:00Z',
        }),
      ),
    );
    mountCard();
    expect(await screen.findByText(maliciousName)).toBeTruthy();
    expect(document.querySelector('img[onerror]')).toBeNull();
  });

  it('C6 snapshots approve payload, disables both buttons, navigates once and keeps the redirect secret out of logs and toasts', async () => {
    let body: unknown;
    let release!: () => void;
    let started!: () => void;
    const startedPromise = new Promise<void>((resolve) => (started = resolve));
    const gate = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.post(
        `${BASE}/v1/mcp/authorization-requests/:requestId/decision`,
        async ({ request }) => {
          body = await request.json();
          started();
          await gate;
          return HttpResponse.json({ redirect_to: redirectTo });
        },
      ),
    );
    const consoleSpies = ['debug', 'info', 'log', 'warn', 'error'].map((key) =>
      vi.spyOn(console, key as 'debug').mockImplementation(() => {}),
    );
    const beforeToasts = get(toasts);
    const client = mountCard();
    await screen.findByRole('heading', { name: /connect claude code to your account/i });
    const approve = screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement;
    const deny = screen.getByRole('button', { name: 'Deny' }) as HTMLButtonElement;
    await fireEvent.click(approve);
    await startedPromise;
    expect(body).toEqual({ decision: 'approve' });
    expect(approve.disabled).toBe(true);
    expect(deny.disabled).toBe(true);
    release();
    await waitFor(() => expect(window.location.assign).toHaveBeenCalledTimes(1));
    expect(window.location.assign).toHaveBeenCalledWith(redirectTo);
    expect(client.getQueryData(mcpKeys.request(requestId))).toBeUndefined();
    expect(consoleSpies.every((spy) => !JSON.stringify(spy.mock.calls).includes(redirectTo))).toBe(
      true,
    );
    expect(get(toasts).map((toast) => toast.message)).toEqual(
      beforeToasts.map((toast) => toast.message),
    );
    expect((await screen.findByRole('status')).textContent).toContain(
      'Done. You can close this tab.',
    );
  });

  it('C7 sends deny through the same redirect navigation', async () => {
    let body: unknown;
    server.use(
      http.post(
        `${BASE}/v1/mcp/authorization-requests/:requestId/decision`,
        async ({ request }) => {
          body = await request.json();
          return HttpResponse.json({
            redirect_to: 'https://client.example.test/denied?code=secret',
          });
        },
      ),
    );
    mountCard();
    await screen.findByRole('button', { name: 'Deny' });
    await fireEvent.click(screen.getByRole('button', { name: 'Deny' }));
    await waitFor(() => expect(window.location.assign).toHaveBeenCalledTimes(1));
    expect(body).toEqual({ decision: 'deny' });
    expect(window.location.assign).toHaveBeenCalledWith(
      'https://client.example.test/denied?code=secret',
    );
  });

  it('checklist 2 and 3 remounts for a new request and ignores a late decision from the old one', async () => {
    const firstRequest = 'first_request_1234567890';
    const secondRequest = 'second_request_1234567890';
    let releaseFirst!: () => void;
    let firstStarted!: () => void;
    const firstGate = new Promise<void>((resolve) => (releaseFirst = resolve));
    const firstStartedPromise = new Promise<void>((resolve) => (firstStarted = resolve));
    server.use(
      http.get(`${BASE}/v1/mcp/authorization-requests/:requestId`, ({ params }) =>
        HttpResponse.json({
          request_id: params.requestId,
          client: {
            name: params.requestId === firstRequest ? 'First app' : 'Second app',
            verified: false,
            verified_name: null,
            redirect: { kind: 'loopback', host: '127.0.0.1' },
          },
          scopes: ['studio:read'],
          expires_at: '2026-12-13T13:00:00Z',
        }),
      ),
      http.post(`${BASE}/v1/mcp/authorization-requests/:requestId/decision`, async ({ params }) => {
        if (params.requestId === firstRequest) {
          firstStarted();
          await firstGate;
        }
        return HttpResponse.json({ redirect_to: redirectTo });
      }),
    );
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const { rerender } = render(QueryHarness, {
      props: {
        component: KeyedConsentHarness as Component<object>,
        componentProps: { requestId: firstRequest },
        client,
      },
    });

    await screen.findByRole('heading', { name: 'Connect First app to your account?' });
    await fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await firstStartedPromise;
    expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(
      true,
    );

    await rerender({
      component: KeyedConsentHarness as Component<object>,
      componentProps: { requestId: secondRequest },
      client,
    });
    await screen.findByRole('heading', { name: 'Connect Second app to your account?' });
    expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    releaseFirst();
    await waitFor(() => expect(client.getQueryData(mcpKeys.request(secondRequest))).toBeTruthy());
    expect(window.location.assign).not.toHaveBeenCalled();
  });

  it('C8 shows the close-tab message for loopback and omits it for web redirects', async () => {
    mountCard();
    await screen.findByRole('button', { name: 'Approve' });
    await fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect((await screen.findByRole('status')).textContent).toContain(
      'Done. You can close this tab.',
    );

    cleanup();
    Object.defineProperty(window, 'location', {
      value: { assign: vi.fn(), href: '', pathname: '/connect/authorize' },
      writable: true,
      configurable: true,
    });
    server.use(
      http.get(`${BASE}/v1/mcp/authorization-requests/:requestId`, () =>
        HttpResponse.json({
          request_id: requestId,
          client: {
            name: 'Claude',
            verified: true,
            verified_name: 'Claude',
            redirect: { kind: 'web', host: 'claude.ai' },
          },
          scopes: ['studio:read'],
          expires_at: '2026-12-13T13:00:00Z',
        }),
      ),
    );
    mountCard();
    await screen.findByRole('button', { name: 'Approve' });
    await fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(window.location.assign).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('Done. You can close this tab.')).toBeNull();
  });

  it('C9 maps decision 404 to expired and 428 to the legal hint without an automatic resend', async () => {
    setMcpMockState({ decisionStatus: 404 });
    mountCard();
    await screen.findByRole('button', { name: 'Approve' });
    await fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(
      await screen.findByRole('heading', { name: /request has expired or was already answered/i }),
    ).toBeTruthy();

    cleanup();
    setMcpMockState({ decisionStatus: 428 });
    let decisions = 0;
    server.use(
      http.post(`${BASE}/v1/mcp/authorization-requests/:requestId/decision`, () => {
        decisions += 1;
        return HttpResponse.json(
          { error: 'legal_acceptance_required', message: 'required', status_code: 428 },
          { status: 428 },
        );
      }),
    );
    mountCard();
    await screen.findByRole('button', { name: 'Approve' });
    await fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await screen.findByText('Accept the updated terms, then choose again.');
    expect(decisions).toBe(1);
  });

  it('C9 leaves the single-use request query intact after a 401', async () => {
    setMcpMockState({ decisionStatus: 401 });
    const client = mountCard();
    await screen.findByRole('button', { name: 'Approve' });
    await fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(silentRefreshMock).toHaveBeenCalled());
    expect(client.getQueryData(mcpKeys.request(requestId))).toBeTruthy();
    expect(window.location.assign).not.toHaveBeenCalled();
  });

  it('C12 shows the unavailable state when the MCP feature returns not_found', async () => {
    setMcpMockState({ available: false });
    mountCard();
    expect(
      await screen.findByRole('heading', { name: "Connecting apps isn't available here." }),
    ).toBeTruthy();
  });
});
