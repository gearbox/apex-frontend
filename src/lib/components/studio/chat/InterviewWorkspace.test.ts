import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import { setAuth, clearAuth } from '$lib/stores/auth';
import { makeUserProfile } from '../../../../mocks/factories/user';
import { makeArtist } from '../../../../mocks/factories/studio';
import { server } from '../../../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { clearAllInterviewComposersForTesting } from '$lib/studio/chat/interviewComposer.svelte';
import { clearAllChatStreamsForTesting } from '$lib/studio/chat/chatStreams.svelte';
import InterviewWorkspace from './InterviewWorkspace.svelte';

const pageState = vi.hoisted(() => ({
  page: {
    params: { id: 'artist-workspace', chatId: undefined as string | undefined },
    route: { id: '/app/artists/[id]/interview/new' },
    url: new URL('http://localhost/app/artists/artist-workspace/interview/new'),
  },
}));

vi.mock('$app/stores', () => ({
  page: {
    subscribe: (callback: (value: typeof pageState.page) => void) => {
      callback(pageState.page);
      return () => {};
    },
  },
}));

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

afterEach(() => {
  cleanup();
  clearAuth();
  clearAllInterviewComposersForTesting();
  clearAllChatStreamsForTesting();
});

describe('InterviewWorkspace', () => {
  it('has one page heading and keeps the privacy and price notes visible for a new chat', async () => {
    setAuth(
      { accessToken: 'a', refreshToken: 'r', expiresAt: 'later', contentCookieExpiresAt: 'later' },
      makeUserProfile({ id: 'interview-workspace-user' }),
    );
    server.use(
      http.get(`${BASE}/v1/studio/artists/artist-workspace`, () =>
        HttpResponse.json(makeArtist({ id: 'artist-workspace', name: 'Mira Vale' })),
      ),
    );
    render(QueryHarness, {
      props: {
        component: InterviewWorkspace as Component<object>,
        componentProps: { artistId: 'artist-workspace', chatId: null },
        client: new QueryClient({
          defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
        }),
      },
    });

    expect(await screen.findByRole('heading', { level: 1, name: 'New interview' })).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText(/Nothing else leaves Vex\.pics\./)).toBeTruthy();
    expect(
      screen.getByText('Each reply uses your tokens. Refunded in full if it fails.'),
    ).toBeTruthy();
  });
});
