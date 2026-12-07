import { describe, expect, it, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import type { Component } from 'svelte';
import type { components } from '$lib/api/types';
import { makeChatMessage } from '../../../../mocks/factories/chat';
import { makeMemory } from '../../../../mocks/factories/studio';
import { MOCK_BASE_URL as BASE } from '../../../../mocks/config';
import { server } from '../../../../mocks/server';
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

  it('renders every delta after mount', async () => {
    const streams = new ChatStreams();
    const message = makeChatMessage({
      id: 'artist-live',
      chat_id: 'chat_mock_001',
      role: 'artist',
      status: 'pending',
      content: '',
    });
    renderBubble({ message, artistId: 'artist-1', streams });
    streams.delta({ chat_id: message.chat_id, message_id: message.id, seq: 1, text: 'Hello ' });
    streams.delta({ chat_id: message.chat_id, message_id: message.id, seq: 2, text: 'there' });
    await waitFor(() => expect(screen.getByText(/Hello there/)).toBeTruthy());
  });

  it('renders the first delta after a pending event', async () => {
    const streams = new ChatStreams();
    const message = makeChatMessage({
      id: 'artist-pending-first',
      chat_id: 'chat_mock_001',
      role: 'artist',
      status: 'pending',
      content: '',
    });
    renderBubble({ message, artistId: 'artist-1', streams });
    streams.updated({
      chat_id: message.chat_id,
      message_id: message.id,
      status: 'pending',
      revision: 1,
    });
    streams.delta({
      chat_id: message.chat_id,
      message_id: message.id,
      seq: 1,
      text: 'First words',
    });
    await waitFor(() => expect(screen.getByText(/First words/)).toBeTruthy());
    expect(screen.queryByLabelText('Writing a reply…')).toBeNull();
  });

  it('shows the typing indicator when a gap arrives after mount', async () => {
    const streams = new ChatStreams();
    const message = makeChatMessage({
      id: 'artist-gap',
      chat_id: 'chat_mock_001',
      role: 'artist',
      status: 'pending',
      content: '',
    });
    renderBubble({ message, artistId: 'artist-1', streams });
    streams.delta({ chat_id: message.chat_id, message_id: message.id, seq: 2, text: 'missed' });
    expect(await screen.findByLabelText('Writing a reply…')).toBeTruthy();
  });

  it('keeps terminal streamed text without the caret until REST replaces it', async () => {
    const streams = new ChatStreams();
    const message = makeChatMessage({
      id: 'artist-terminal',
      chat_id: 'chat_mock_001',
      role: 'artist',
      status: 'pending',
      content: '',
    });
    renderBubble({ message, artistId: 'artist-1', streams });
    streams.delta({
      chat_id: message.chat_id,
      message_id: message.id,
      seq: 1,
      text: 'Whole reply',
    });
    streams.updated({
      chat_id: message.chat_id,
      message_id: message.id,
      status: 'complete',
      revision: 2,
    });
    await waitFor(() => expect(screen.getByText('Whole reply')).toBeTruthy());
    expect(screen.queryByText('▍')).toBeNull();
  });

  it('a reply that fails after streaming never shows the partial text', async () => {
    const streams = new ChatStreams();
    const message = makeChatMessage({
      id: 'artist-failed-stream',
      chat_id: 'chat_mock_001',
      role: 'artist',
      status: 'pending',
      content: '',
    });
    renderBubble({ message, artistId: 'artist-1', streams });
    streams.delta({
      chat_id: message.chat_id,
      message_id: message.id,
      seq: 1,
      text: 'partial answer',
    });
    await waitFor(() => expect(screen.getByText(/partial answer/)).toBeTruthy());

    streams.updated({
      chat_id: message.chat_id,
      message_id: message.id,
      status: 'failed',
      revision: 2,
    });
    await waitFor(() => {
      expect(screen.queryByText(/partial answer/)).toBeNull();
      expect(screen.getByLabelText('Writing a reply…')).toBeTruthy();
    });
  });

  it('lets the user retry a memory title that failed to load', async () => {
    let reads = 0;
    server.use(
      http.get(`${BASE}/v1/studio/memories/memory-used`, () => {
        reads += 1;
        return reads === 1
          ? HttpResponse.json({ error: 'temporary', message: 'temporary failure' }, { status: 500 })
          : HttpResponse.json(makeMemory({ id: 'memory-used', title: 'The first show' }));
      }),
    );
    const message = makeChatMessage({
      id: 'artist-memory',
      role: 'artist',
      status: 'complete',
      content: 'Answer',
      memory_ids_used: ['memory-used'],
    });
    renderBubble({ message, artistId: 'artist-1', streams: new ChatStreams() });
    await fireEvent.click(screen.getByRole('button', { name: 'Memories used: 1' }));
    expect(await screen.findByText('Could not load this memory.')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('link', { name: 'The first show' })).toBeTruthy();
    expect(reads).toBe(2);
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
