import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import { get } from 'svelte/store';
import { makeChat } from '../../../../mocks/factories/chat';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { server } from '../../../../mocks/server';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { toasts, clearToasts } from '$lib/stores/toasts';
import { studioKeys } from '$lib/queries/studio';
import ChatActions from './ChatActions.svelte';

afterEach(() => {
  cleanup();
  clearToasts();
  vi.restoreAllMocks();
});

describe('ChatActions', () => {
  it('a delete that finishes after leaving does not navigate', async () => {
    const chat = makeChat({ id: 'chat-late-delete', artist_id: 'artist-1' });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(studioKeys.chat(chat.id), chat);
    let finishRequest!: () => void;
    let markStarted!: () => void;
    const requestStarted = new Promise<void>((resolve) => (markStarted = resolve));
    const request = new Promise<void>((resolve) => (finishRequest = resolve));
    server.use(
      http.delete(`${BASE}/v1/studio/chats/${chat.id}`, async () => {
        markStarted();
        await request;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const ondeleted = vi.fn();
    const view = render(QueryHarness, {
      props: {
        component: ChatActions as Component<object>,
        componentProps: { chat, menu: false, ondeleted },
        client,
      },
    });

    await fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('dialog');
    await fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await requestStarted;
    view.unmount();
    finishRequest();

    await vi.waitFor(() => expect(get(toasts)).toHaveLength(1));
    expect(ondeleted).not.toHaveBeenCalled();
    expect(get(toasts)[0]).toMatchObject({
      type: 'success',
      message: 'This interview was deleted.',
    });
    expect(client.getQueryData(studioKeys.chat(chat.id))).toBeUndefined();
    client.clear();
  });
});
