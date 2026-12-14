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
const navigationMock = vi.hoisted(() => ({ beforeNavigate: vi.fn(), goto: vi.fn() }));
vi.mock('$app/navigation', () => navigationMock);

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
  navigationMock.beforeNavigate.mockClear();
  Object.defineProperty(window, 'location', {
    value: {
      assign: vi.fn(),
      href: `http://localhost/connect/authorize?request=${requestId}`,
      pathname: '/connect/authorize',
    },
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
    expect(
      client
        .getMutationCache()
        .findAll({ mutationKey: mcpKeys.decision(requestId), exact: true })
        .at(-1)?.state.data,
    ).toBeUndefined();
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
    window.location.href = `http://localhost/connect/authorize?request=${secondRequest}`;
    releaseFirst();
    await waitFor(() => expect(client.getQueryData(mcpKeys.request(secondRequest))).toBeTruthy());
    expect(window.location.assign).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it('R3 keeps a pending decision across a locale remount and hands it off once', async () => {
    let release!: () => void;
    let started!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const startedPromise = new Promise<void>((resolve) => (started = resolve));
    server.use(
      http.post(`${BASE}/v1/mcp/authorization-requests/:requestId/decision`, async () => {
        started();
        await gate;
        return HttpResponse.json({ redirect_to: redirectTo });
      }),
    );
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const { rerender } = render(QueryHarness, {
      props: {
        component: KeyedConsentHarness as Component<object>,
        componentProps: { requestId, remountKey: 'en' },
        client,
      },
    });

    await screen.findByRole('button', { name: 'Approve' });
    await fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await startedPromise;
    expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(
      true,
    );

    await rerender({
      component: KeyedConsentHarness as Component<object>,
      componentProps: { requestId, remountKey: 'ru' },
      client,
    });
    expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    release();

    await waitFor(() => expect(window.location.assign).toHaveBeenCalledTimes(1));
    expect(window.location.assign).toHaveBeenCalledWith(redirectTo);
    expect(await screen.findByRole('status')).toHaveProperty(
      'textContent',
      'Done. You can close this tab.',
    );
  });

  it('R1 a finished decision survives a locale remount without refetching the request', async () => {
    let requestGets = 0;
    server.use(
      http.get(`${BASE}/v1/mcp/authorization-requests/:requestId`, () => {
        requestGets += 1;
        return HttpResponse.json({
          request_id: requestId,
          client: {
            name: 'Claude Code',
            verified: false,
            verified_name: null,
            redirect: { kind: 'loopback', host: '127.0.0.1' },
          },
          scopes: ['studio:read'],
          expires_at: '2026-12-13T13:00:00Z',
        });
      }),
      http.post(`${BASE}/v1/mcp/authorization-requests/:requestId/decision`, () =>
        HttpResponse.json({ redirect_to: redirectTo }),
      ),
    );
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const { rerender } = render(QueryHarness, {
      props: {
        component: KeyedConsentHarness as Component<object>,
        componentProps: { requestId, remountKey: 'en' },
        client,
      },
    });

    await screen.findByRole('button', { name: 'Approve' });
    expect(requestGets).toBe(1);
    await fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect((await screen.findByRole('status')).textContent).toContain(
      'Done. You can close this tab.',
    );
    await waitFor(() => expect(client.getQueryData(mcpKeys.request(requestId))).toBeUndefined());

    await rerender({
      component: KeyedConsentHarness as Component<object>,
      componentProps: { requestId, remountKey: 'ru' },
      client,
    });
    expect((await screen.findByRole('status')).textContent).toContain(
      'Done. You can close this tab.',
    );
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(
      screen.queryByRole('heading', { name: /request has expired or was already answered/i }),
    ).toBeNull();
    expect(requestGets).toBe(1);
  });

  it('R1 decision 401 is recoverable with an authenticated session and does not resend', async () => {
    setMcpMockState({ decisionStatus: 401 });
    let decisions = 0;
    server.use(
      http.post(`${BASE}/v1/mcp/authorization-requests/:requestId/decision`, async () => {
        decisions += 1;
        return HttpResponse.json(
          { error: 'unauthorized', message: 'unauthorized', status_code: 401 },
          { status: 401 },
        );
      }),
    );
    const client = mountCard();
    await screen.findByRole('button', { name: 'Approve' });
    await fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText("We couldn't confirm your sign-in. Try again.")).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect((screen.getByRole('button', { name: 'Deny' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(client.getQueryData(mcpKeys.request(requestId))).toBeTruthy();
    expect(decisions).toBe(1);
    await fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() =>
      expect(screen.queryByText("We couldn't confirm your sign-in. Try again.")).toBeNull(),
    );
    expect(decisions).toBe(1);

    cleanup();
    setAuthStatus('authenticated');
    silentRefreshMock.mockImplementation(async () => {
      setAuthStatus('unauthenticated');
      return { ok: false, reason: 'network' };
    });
    mountCard();
    await screen.findByRole('button', { name: 'Approve' });
    await fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(silentRefreshMock).toHaveBeenCalled());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy();
    expect(window.location.assign).not.toHaveBeenCalled();
    expect(decisions).toBe(2);
  });

  it.each([
    ['200 loopback', 200, 'loopback', ''],
    ['200 web', 200, 'web', ''],
    ['400', 400, 'loopback', 'bad_request'],
    ['401', 401, 'loopback', 'unauthorized'],
    ['404 expired', 404, 'loopback', 'mcp_request_not_found'],
    ['404 unavailable', 404, 'loopback', 'not_found'],
    ['428', 428, 'loopback', 'legal_acceptance_required'],
    ['500', 500, 'loopback', 'internal_error'],
    ['network error', 0, 'loopback', ''],
  ])(
    'R2 settled decision outcome %s never leaves buttons disabled',
    async (name, status, redirectKind, errorCode) => {
      server.use(
        http.get(`${BASE}/v1/mcp/authorization-requests/:requestId`, () =>
          HttpResponse.json({
            request_id: requestId,
            client: {
              name: 'Claude',
              verified: true,
              verified_name: 'Claude',
              redirect: {
                kind: redirectKind,
                host: redirectKind === 'web' ? 'claude.ai' : '127.0.0.1',
              },
            },
            scopes: ['studio:read'],
            expires_at: '2026-12-13T13:00:00Z',
          }),
        ),
        http.post(`${BASE}/v1/mcp/authorization-requests/:requestId/decision`, () => {
          if (status === 0) return HttpResponse.error();
          if (status === 200) return HttpResponse.json({ redirect_to: redirectTo });
          return HttpResponse.json(
            { error: errorCode, message: errorCode, status_code: status },
            { status },
          );
        }),
      );
      mountCard();
      await screen.findByRole('button', { name: 'Approve' });
      await fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

      if (status === 200) {
        await waitFor(() => expect(window.location.assign).toHaveBeenCalledTimes(1));
      } else if (status === 404 && errorCode === 'mcp_request_not_found') {
        await screen.findByRole('heading', {
          name: /request has expired or was already answered/i,
        });
      } else if (status === 404) {
        await screen.findByRole('heading', { name: "Connecting apps isn't available here." });
      } else if (status === 428) {
        await screen.findByText('Accept the updated terms, then choose again.');
      } else if (status === 401) {
        await screen.findByText("We couldn't confirm your sign-in. Try again.");
      } else {
        await screen.findByRole('alert');
      }

      await waitFor(() => {
        const approve = screen.queryByRole('button', {
          name: 'Approve',
        }) as HTMLButtonElement | null;
        const deny = screen.queryByRole('button', { name: 'Deny' }) as HTMLButtonElement | null;
        if (approve) expect(approve.disabled, `${name}: approve`).toBe(false);
        if (deny) expect(deny.disabled, `${name}: deny`).toBe(false);
      });
    },
  );

  it('R5 blocks in-app navigation while a decision is pending and allows it after settlement', async () => {
    let release!: () => void;
    let started!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const startedPromise = new Promise<void>((resolve) => (started = resolve));
    server.use(
      http.post(`${BASE}/v1/mcp/authorization-requests/:requestId/decision`, async () => {
        started();
        await gate;
        return HttpResponse.json({ redirect_to: redirectTo });
      }),
    );
    mountCard();
    await screen.findByRole('button', { name: 'Approve' });
    await fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await startedPromise;

    const navigationGuard = navigationMock.beforeNavigate.mock.calls.at(-1)?.[0] as
      ((navigation: { type: string; cancel: () => void }) => void) | undefined;
    expect(navigationGuard).toBeTypeOf('function');
    const cancel = vi.fn();
    navigationGuard?.({ type: 'goto', cancel });
    expect(cancel).toHaveBeenCalledOnce();
    navigationGuard?.({ type: 'leave', cancel });
    expect(cancel).toHaveBeenCalledOnce();

    release();
    await waitFor(() => expect(window.location.assign).toHaveBeenCalledOnce());
    navigationGuard?.({ type: 'goto', cancel });
    expect(cancel).toHaveBeenCalledOnce();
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
      value: {
        assign: vi.fn(),
        href: `http://localhost/connect/authorize?request=${requestId}`,
        pathname: '/connect/authorize',
      },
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
