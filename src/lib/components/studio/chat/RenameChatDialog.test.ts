import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { get } from 'svelte/store';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import { makeChat } from '../../../../mocks/factories/chat';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { clearToasts, toasts } from '$lib/stores/toasts';
import RenameChatDialog from './RenameChatDialog.svelte';
import RenameChatDialogTestHarness from './RenameChatDialogTestHarness.svelte';

afterEach(() => {
  cleanup();
  clearToasts();
});

describe('RenameChatDialog', () => {
  it('focuses its title field, normalizes the title and closes on success', async () => {
    const chat = makeChat({ id: 'chat-rename', title: 'Old title' });
    const onclose = vi.fn();
    let savedTitle = '';
    server.use(
      http.patch(`${BASE}/v1/studio/chats/${chat.id}`, async ({ request }) => {
        const body = (await request.json()) as { title: string };
        savedTitle = body.title;
        return HttpResponse.json({ ...chat, title: body.title });
      }),
    );
    render(QueryHarness, {
      props: {
        component: RenameChatDialog as Component<object>,
        componentProps: { chat, onclose },
        client: new QueryClient({
          defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
        }),
      },
    });

    const input = await screen.findByRole('textbox');
    await waitFor(() => expect(document.activeElement).toBe(input));
    await fireEvent.input(input, { target: { value: '  New   title  ' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(savedTitle).toBe('New title');
  });

  it('closes on Escape and rejects titles over 120 code points', async () => {
    const onclose = vi.fn();
    render(QueryHarness, {
      props: {
        component: RenameChatDialog as Component<object>,
        componentProps: { chat: makeChat({ id: 'chat-rename-long' }), onclose },
        client: new QueryClient({
          defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
        }),
      },
    });
    const dialog = await screen.findByRole('dialog');
    await fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onclose).toHaveBeenCalledOnce();
    await fireEvent.input(screen.getByRole('textbox'), { target: { value: 'x'.repeat(121) } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert').textContent).toContain('120 characters');
  });

  it('an unchanged title closes without a request', async () => {
    const chat = makeChat({ id: 'chat-rename-unchanged', title: 'Old title' });
    const onclose = vi.fn();
    let requests = 0;
    server.use(
      http.patch(`${BASE}/v1/studio/chats/${chat.id}`, async ({ request }) => {
        requests += 1;
        const body = (await request.json()) as { title: string };
        return HttpResponse.json({ ...chat, title: body.title });
      }),
    );
    render(QueryHarness, {
      props: {
        component: RenameChatDialog as Component<object>,
        componentProps: { chat, onclose },
        client: new QueryClient({
          defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
        }),
      },
    });

    await fireEvent.input(await screen.findByRole('textbox'), {
      target: { value: ' Old   title ' },
    });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onclose).toHaveBeenCalledOnce());
    expect(requests).toBe(0);
  });

  it('a rename that fails after the sheet closed only toasts', async () => {
    const chat = makeChat({ id: 'chat-rename-late-failure', title: 'Old title' });
    const onclose = vi.fn();
    let releaseRequest!: () => void;
    let markStarted!: () => void;
    const requestStarted = new Promise<void>((resolve) => (markStarted = resolve));
    const request = new Promise<void>((resolve) => (releaseRequest = resolve));
    server.use(
      http.patch(`${BASE}/v1/studio/chats/${chat.id}`, async () => {
        markStarted();
        await request;
        return HttpResponse.json(
          { error: 'internal_error', message: 'failed', status_code: 500 },
          { status: 500 },
        );
      }),
    );
    render(QueryHarness, {
      props: {
        component: RenameChatDialogTestHarness as Component<object>,
        componentProps: { chat, onclose },
        client: new QueryClient({
          defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
        }),
      },
    });

    await fireEvent.input(await screen.findByRole('textbox'), { target: { value: 'New title' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await requestStarted;
    await fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onclose).toHaveBeenCalledOnce();
    releaseRequest();

    await waitFor(() => expect(get(toasts)).toHaveLength(1));
    expect(get(toasts)[0]).toMatchObject({
      type: 'error',
      message: 'This interview could not be renamed.',
    });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
