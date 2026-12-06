import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import { studioKeys } from '$lib/queries/studio';
import { mergeSendPair } from '$lib/queries/studioChat';
import { makeChatMessage, makeSendOut } from '../../../mocks/factories/chat';
import { MOCK_BASE_URL as BASE } from '../../../mocks/config';
import { server } from '../../../mocks/server';
import { ChatStreams, clearAllChatStreamsForTesting } from './chatStreams.svelte';
import { createChatEventSink } from './chatEventSink';

afterEach(() => {
  vi.restoreAllMocks();
  clearAllChatStreamsForTesting();
});

describe('chat event sink', () => {
  it('keeps frames received before the send pair, then renders them from the stream store', () => {
    const qc = new QueryClient();
    const streams = new ChatStreams();
    const sink = createChatEventSink({ queryClient: qc, streams });
    sink.delta({ chat_id: 'chat-1', message_id: 'artist-1', seq: 1, text: 'A live ' });
    mergeSendPair(qc, 'chat-1', makeSendOut('chat-1', {}, { id: 'artist-1' }), true);
    expect(streams.view('artist-1')).toEqual({ text: 'A live ', broken: false, streaming: true });
    qc.clear();
  });

  it('terminal after a sequence gap fetches the full REST message and settles the stream', async () => {
    const qc = new QueryClient();
    const streams = new ChatStreams();
    const pending = makeChatMessage({
      id: 'artist-1',
      chat_id: 'chat-1',
      role: 'artist',
      status: 'pending',
      position: 2,
      content: '',
    });
    qc.setQueryData(studioKeys.chatMessage(pending.id), pending);
    streams.delta({ chat_id: 'chat-1', message_id: pending.id, seq: 1, text: 'half' });
    streams.delta({ chat_id: 'chat-1', message_id: pending.id, seq: 3, text: 'gap' });
    const complete = {
      ...pending,
      status: 'complete' as const,
      content: 'the complete answer',
      revision: 2,
    };
    let reads = 0;
    const sink = createChatEventSink({
      queryClient: qc,
      streams,
      fetchMessage: async (id) => {
        reads += 1;
        qc.setQueryData(studioKeys.chatMessage(id), complete);
      },
    });
    sink.messageUpdated({
      chat_id: 'chat-1',
      message_id: pending.id,
      status: 'complete',
      revision: 2,
    });
    await vi.waitFor(() => expect(reads).toBe(1));
    expect(streams.view(pending.id)).toEqual({ text: '', broken: false, streaming: false });
    expect(qc.getQueryData<typeof complete>(studioKeys.chatMessage(pending.id))?.content).toBe(
      'the complete answer',
    );
    qc.clear();
  });

  it('invalidates chat messages and every chat list when an uncached terminal arrives', () => {
    const qc = new QueryClient();
    const streams = new ChatStreams();
    const invalidate = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    const fetchMessage = vi.fn().mockResolvedValue(undefined);
    const sink = createChatEventSink({ queryClient: qc, streams, fetchMessage });
    sink.messageUpdated({
      chat_id: 'chat-1',
      message_id: 'unknown',
      status: 'failed',
      revision: 2,
    });
    expect(fetchMessage).not.toHaveBeenCalled();
    expect(invalidate).toHaveBeenCalledWith({ queryKey: studioKeys.chatMessages('chat-1') });
    expect(invalidate).toHaveBeenCalledWith(
      expect.objectContaining({ predicate: expect.any(Function) }),
    );
    qc.clear();
  });

  it('reconciles pending messages on connect, poll and visible, and does no empty tick request', async () => {
    const qc = new QueryClient();
    const streams = new ChatStreams();
    const pending = makeChatMessage({
      id: 'artist-pending',
      chat_id: 'chat-1',
      role: 'artist',
      status: 'pending',
      position: 2,
      content: '',
    });
    let reads = 0;
    server.use(
      http.get(`${BASE}/v1/studio/chat-messages/artist-pending`, () => {
        reads += 1;
        return HttpResponse.json({
          ...pending,
          status: 'complete',
          content: 'finished',
          revision: 2,
        });
      }),
    );
    const sink = createChatEventSink({ queryClient: qc, streams });
    await sink.reconcile('poll');
    expect(reads).toBe(0);
    qc.setQueryData(studioKeys.chatMessage(pending.id), pending);
    streams.delta({ chat_id: pending.chat_id, message_id: pending.id, seq: 1, text: 'partial' });
    await sink.reconcile('connected');
    expect(streams.view(pending.id)).toEqual({ text: '', broken: false, streaming: false });
    expect(reads).toBe(1);
    qc.setQueryData(studioKeys.chatMessage(pending.id), pending);
    await sink.reconcile('visible');
    expect(reads).toBe(2);
    qc.clear();
  });
});
