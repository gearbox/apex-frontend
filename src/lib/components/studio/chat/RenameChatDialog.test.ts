import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import { makeChat } from '../../../../mocks/factories/chat';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import RenameChatDialog from './RenameChatDialog.svelte';

afterEach(cleanup);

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
});
