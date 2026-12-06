import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import { makeChat } from '../../../../mocks/factories/chat';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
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
});
