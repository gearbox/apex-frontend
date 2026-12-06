import { describe, expect, it, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import type { Component } from 'svelte';
import type { components } from '$lib/api/types';
import { makeChatMessage } from '../../../../mocks/factories/chat';
import QueryHarness from '../../../../tests/QueryHarness.svelte';
import { ChatStreams } from '$lib/studio/chat/chatStreams.svelte';
import {
  clearAllInterviewComposersForTesting,
  getInterviewComposer,
  type InterviewComposer,
} from '$lib/studio/chat/interviewComposer.svelte';
import ChatMessageBubble from './ChatMessageBubble.svelte';

function renderBubble(props: {
  message: components['schemas']['MessageOut'];
  artistId: string;
  question?: string;
  composer?: InterviewComposer;
  streams: ChatStreams;
}) {
  render(QueryHarness, {
    props: {
      component: ChatMessageBubble as Component<object>,
      componentProps: props,
      client: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    },
  });
}

afterEach(() => {
  cleanup();
  clearAllInterviewComposersForTesting();
});

describe('ChatMessageBubble', () => {
  it('renders model text literally instead of parsing HTML', () => {
    const message = makeChatMessage({
      id: 'artist-1',
      role: 'artist',
      status: 'complete',
      content: '<img src=x onerror=alert(1)>',
    });
    renderBubble({ message, artistId: 'artist-1', streams: new ChatStreams() });
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
  });

  it('shows a typing indicator after a broken stream', () => {
    const streams = new ChatStreams();
    streams.delta({ chat_id: 'chat_mock_001', message_id: 'artist-1', seq: 2, text: 'missed' });
    const message = makeChatMessage({
      id: 'artist-1',
      role: 'artist',
      status: 'pending',
      content: '',
    });
    renderBubble({ message, artistId: 'artist-1', streams });
    expect(screen.getByLabelText('Writing a reply…')).toBeTruthy();
    expect(screen.queryByText('missed')).toBeNull();
  });

  it('explains failed replies and asks before replacing a typed composer draft', async () => {
    const composer = getInterviewComposer('user', 'chat_mock_001');
    composer.setText('a different draft');
    const message = makeChatMessage({
      id: 'artist-failed',
      chat_id: 'chat_mock_001',
      position: 2,
      role: 'artist',
      status: 'failed',
      error_code: 'content_policy_refused',
      content: '',
    });
    renderBubble({
      message,
      artistId: 'artist_mock_001',
      question: 'Ask about the first song',
      composer,
      streams: new ChatStreams(),
    });
    expect(screen.getByText(/content rules/)).toBeTruthy();
    expect(screen.getByText('Refunded')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Ask again' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(composer.text).toBe('a different draft');
    await fireEvent.click(screen.getByRole('button', { name: 'Replace' }));
    expect(composer.text).toBe('Ask about the first song');
  });
});
