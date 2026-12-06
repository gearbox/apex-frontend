import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import { makeChat } from '../../../../mocks/factories/chat';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { server } from '../../../../mocks/server';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import ChatList from './ChatList.svelte';

function renderList() {
  render(QueryHarness, {
    props: {
      component: ChatList as Component<object>,
      componentProps: { artistId: 'artist-list' },
      client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    },
  });
}

function serveOneChat() {
  const chat = makeChat({
    id: 'chat-actions',
    artist_id: 'artist-list',
    title: 'Interview actions',
  });
  server.use(
    http.get(`${BASE}/v1/studio/artists/artist-list/chats`, () =>
      HttpResponse.json({ items: [chat], limit: 30, has_more: false, next_cursor: null }),
    ),
  );
}

afterEach(cleanup);

describe('ChatList', () => {
  it('loads another page on demand and retains the first page', async () => {
    const first = makeChat({
      id: 'chat-first',
      artist_id: 'artist-list',
      title: 'First interview',
    });
    const second = makeChat({
      id: 'chat-second',
      artist_id: 'artist-list',
      title: 'Second interview',
    });
    server.use(
      http.get(`${BASE}/v1/studio/artists/artist-list/chats`, ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        return cursor
          ? HttpResponse.json({ items: [second], limit: 30, has_more: false, next_cursor: null })
          : HttpResponse.json({
              items: [first],
              limit: 30,
              has_more: true,
              next_cursor: 'opaque-next',
            });
      }),
    );
    renderList();
    expect(await screen.findByText('First interview')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Second interview')).toBeTruthy();
    expect(screen.getByText('First interview')).toBeTruthy();
  });

  it('row menu closes on Escape and returns focus to its trigger', async () => {
    serveOneChat();
    renderList();
    await screen.findByText('Interview actions');
    const trigger = screen.getByRole('button', { name: 'More' });
    await fireEvent.click(trigger);
    expect(screen.getByRole('menu')).toBeTruthy();
    await fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });

  it('row menu closes on an outside click', async () => {
    serveOneChat();
    renderList();
    await screen.findByText('Interview actions');
    await fireEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(screen.getByRole('menu')).toBeTruthy();
    await fireEvent.click(document.body);
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('opens Rename and Delete dialogs from the row menu', async () => {
    serveOneChat();
    renderList();
    await screen.findByText('Interview actions');
    await fireEvent.click(screen.getByRole('button', { name: 'More' }));
    await fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await fireEvent.click(screen.getByRole('button', { name: 'More' }));
    await fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });
});
