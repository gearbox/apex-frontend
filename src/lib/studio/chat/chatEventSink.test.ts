import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import { studioKeys } from '$lib/queries/studio';
import { mergeSendPair } from '$lib/queries/studioChat';
import { makeChatMessage, makeSendOut } from '../../../mocks/factories/chat';
import { MOCK_BASE_URL as BASE } from '../../../mocks/config';
import { server } from '../../../mocks/server';
import { ChatStreams, clearAllChatStreamsForTesting } from './chatStreams.svelte';
import {
  CHAT_RETRY_BASE_MS,
  CHAT_RETRY_MAX_MS,
  CHAT_SILENCE_MS,
  CHAT_WATCH_TICK_MS,
  createChatEventSink,
  type ChatClock,
} from './chatEventSink';

function makeClock() {
  vi.useFakeTimers({ toFake: ['Date'] });
  let now = Date.now();
  const callbacks = new Set<() => void>();
  const clock: ChatClock = {
    now: () => now,
    setInterval(fn) {
      callbacks.add(fn);
      return fn;
    },
    clearInterval(handle) {
      callbacks.delete(handle as () => void);
    },
  };
  return {
    clock,
    advance(ms: number) {
      now += ms;
      vi.setSystemTime(now);
      for (const callback of callbacks) callback();
    },
    callbackCount: () => callbacks.size,
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  clearAllChatStreamsForTesting();
});

describe('chat event sink', () => {
  it('keeps frames received before the send pair, then renders them from the stream store', async () => {
    const qc = new QueryClient();
    const streams = new ChatStreams();
    const sink = createChatEventSink({ queryClient: qc, streams });
    sink.delta({ chat_id: 'chat-1', message_id: 'artist-1', seq: 1, text: 'A live ' });
    await mergeSendPair(qc, 'chat-1', makeSendOut('chat-1', {}, { id: 'artist-1' }), true);
    expect(streams.view('artist-1')).toEqual({
      text: 'A live ',
      broken: false,
      terminal: null,
      streaming: true,
    });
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
    expect(streams.view(pending.id)).toEqual({
      text: '',
      broken: false,
      terminal: null,
      streaming: false,
    });
    expect(qc.getQueryData<typeof complete>(studioKeys.chatMessage(pending.id))?.content).toBe(
      'the complete answer',
    );
    qc.clear();
  });

  it('reads an uncached terminal immediately and invalidates chat messages and lists', async () => {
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
    await vi.waitFor(() => expect(fetchMessage).toHaveBeenCalledOnce());
    expect(invalidate).toHaveBeenCalledWith({ queryKey: studioKeys.chatMessages('chat-1') });
    expect(invalidate).toHaveBeenCalledWith(
      expect.objectContaining({ predicate: expect.any(Function) }),
    );
    qc.clear();
  });

  it('a terminal event during an in-flight read triggers one immediate re-read', async () => {
    const qc = new QueryClient();
    const streams = new ChatStreams();
    const pending = makeChatMessage({
      id: 'artist-in-flight',
      chat_id: 'chat-1',
      role: 'artist',
      status: 'pending',
      position: 2,
      content: '',
    });
    const complete = { ...pending, status: 'complete' as const, content: 'finished', revision: 2 };
    qc.setQueryData(studioKeys.chatMessage(pending.id), pending);
    let releaseFirstRead!: () => void;
    const firstRead = new Promise<void>((resolve) => {
      releaseFirstRead = resolve;
    });
    let reads = 0;
    const sink = createChatEventSink({
      queryClient: qc,
      streams,
      fetchMessage: async (id) => {
        reads += 1;
        if (reads === 1) {
          await firstRead;
          qc.setQueryData(studioKeys.chatMessage(id), pending);
        } else {
          qc.setQueryData(studioKeys.chatMessage(id), complete);
        }
      },
    });
    sink.start();
    const reconciliation = sink.reconcile('visible');
    await vi.waitFor(() => expect(reads).toBe(1));
    sink.messageUpdated({
      chat_id: pending.chat_id,
      message_id: pending.id,
      status: 'complete',
      revision: 2,
    });

    releaseFirstRead();
    await reconciliation;
    await vi.waitFor(() => expect(reads).toBe(2));
    expect(qc.getQueryData<typeof complete>(studioKeys.chatMessage(pending.id))).toEqual(complete);
    expect(streams.terminalMessageIds()).toEqual([]);
    sink.dispose();
    qc.clear();
  });

  it('does not re-read when the in-flight read already returned the final reply', async () => {
    const qc = new QueryClient();
    const streams = new ChatStreams();
    const pending = makeChatMessage({
      id: 'artist-flight-final',
      chat_id: 'chat-1',
      role: 'artist',
      status: 'pending',
      position: 2,
      content: '',
    });
    const complete = {
      ...pending,
      status: 'complete' as const,
      content: 'finished while the read was in flight',
      revision: 2,
    };
    qc.setQueryData(studioKeys.chatMessage(pending.id), pending);
    let releaseFirstRead!: () => void;
    const firstRead = new Promise<void>((resolve) => {
      releaseFirstRead = resolve;
    });
    let reads = 0;
    const sink = createChatEventSink({
      queryClient: qc,
      streams,
      fetchMessage: async (id) => {
        reads += 1;
        await firstRead;
        qc.setQueryData(studioKeys.chatMessage(id), complete);
      },
    });
    sink.start();
    const reconciliation = sink.reconcile('visible');
    await vi.waitFor(() => expect(reads).toBe(1));
    sink.messageUpdated({
      chat_id: pending.chat_id,
      message_id: pending.id,
      status: 'complete',
      revision: 2,
    });

    releaseFirstRead();
    await reconciliation;
    await vi.waitFor(() =>
      expect(qc.getQueryData(studioKeys.chatMessage(pending.id))).toEqual(complete),
    );
    expect(reads).toBe(1);
    sink.dispose();
    qc.clear();
  });

  it('a read slower than a tick is not re-queued by the tick', async () => {
    const timer = makeClock();
    const qc = new QueryClient();
    const streams = new ChatStreams();
    const pending = makeChatMessage({
      id: 'artist-flight-tick',
      chat_id: 'chat-1',
      role: 'artist',
      status: 'pending',
      position: 2,
      content: '',
    });
    qc.setQueryData(studioKeys.chatMessage(pending.id), pending);
    let releaseRead!: () => void;
    const heldRead = new Promise<void>((resolve) => {
      releaseRead = resolve;
    });
    let reads = 0;
    const sink = createChatEventSink({
      queryClient: qc,
      streams,
      clock: timer.clock,
      fetchMessage: async () => {
        reads += 1;
        await heldRead;
      },
    });
    sink.start();
    sink.messageUpdated({
      chat_id: pending.chat_id,
      message_id: pending.id,
      status: 'complete',
      revision: 2,
    });
    await vi.waitFor(() => expect(reads).toBe(1));

    timer.advance(CHAT_WATCH_TICK_MS);
    releaseRead();
    await vi.waitFor(() =>
      expect(qc.getQueryData(studioKeys.chatMessage(pending.id))).toEqual(pending),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(reads).toBe(1);
    sink.dispose();
    qc.clear();
  });

  it('retries a failed terminal read with backoff and settles', async () => {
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
    const completed = { ...pending, status: 'complete' as const, content: 'finished', revision: 2 };
    qc.setQueryData(studioKeys.chatMessage(pending.id), pending);
    const timer = makeClock();
    let reads = 0;
    const sink = createChatEventSink({
      queryClient: qc,
      streams,
      clock: timer.clock,
      fetchMessage: async (id) => {
        reads += 1;
        if (reads < 6) throw new Error('temporary read failure');
        qc.setQueryData(studioKeys.chatMessage(id), completed);
      },
    });
    sink.start();
    sink.messageUpdated({
      chat_id: pending.chat_id,
      message_id: pending.id,
      status: 'complete',
      revision: 2,
    });
    await vi.waitFor(() => expect(reads).toBe(1));
    // A duplicate event cannot trigger the retry; the watchdog does.
    sink.messageUpdated({
      chat_id: pending.chat_id,
      message_id: pending.id,
      status: 'complete',
      revision: 2,
    });
    const retryDelays = [
      CHAT_RETRY_BASE_MS,
      CHAT_RETRY_BASE_MS * 2,
      CHAT_RETRY_BASE_MS * 4,
      CHAT_RETRY_MAX_MS,
      CHAT_RETRY_MAX_MS,
    ];
    for (const [index, delay] of retryDelays.entries()) {
      timer.advance(delay - 1);
      expect(reads).toBe(index + 1);
      timer.advance(1);
      await vi.waitFor(() => expect(reads).toBe(index + 2));
    }
    expect(streams.view(pending.id).terminal).toBeNull();
    expect(qc.getQueryData(studioKeys.chatMessage(pending.id))).toEqual(completed);
    sink.dispose();
    qc.clear();
  });

  it('reads a pending reply whose terminal event was lost after 10 s of silence while connected', async () => {
    const qc = new QueryClient();
    const streams = new ChatStreams();
    const pending = makeChatMessage({
      id: 'artist-lost-terminal',
      chat_id: 'chat-1',
      role: 'artist',
      status: 'pending',
      position: 2,
      content: '',
    });
    qc.setQueryData(studioKeys.chatMessage(pending.id), pending);
    streams.delta({ chat_id: pending.chat_id, message_id: pending.id, seq: 1, text: 'partial' });
    const timer = makeClock();
    const fetchMessage = vi.fn(async (id: string) => {
      qc.setQueryData(studioKeys.chatMessage(id), {
        ...pending,
        status: 'complete',
        content: 'finished',
        revision: 2,
      });
    });
    const sink = createChatEventSink({
      queryClient: qc,
      streams,
      clock: timer.clock,
      fetchMessage,
    });
    sink.start();
    timer.advance(CHAT_SILENCE_MS - 1);
    expect(fetchMessage).not.toHaveBeenCalled();
    timer.advance(1);
    await vi.waitFor(() => expect(fetchMessage).toHaveBeenCalledOnce());
    expect(qc.getQueryData<{ status: string }>(studioKeys.chatMessage(pending.id))?.status).toBe(
      'complete',
    );
    sink.dispose();
    qc.clear();
  });

  it('waits for another period of silence after a read still returns pending', async () => {
    const qc = new QueryClient();
    const pending = makeChatMessage({
      id: 'artist-still-pending',
      chat_id: 'chat-1',
      role: 'artist',
      status: 'pending',
      position: 2,
      content: '',
    });
    const complete = { ...pending, status: 'complete' as const, content: 'finished', revision: 2 };
    qc.setQueryData(studioKeys.chatMessage(pending.id), pending);
    const timer = makeClock();
    const fetchMessage = vi.fn(async (id: string) => {
      if (fetchMessage.mock.calls.length === 2)
        qc.setQueryData(studioKeys.chatMessage(id), complete);
    });
    const sink = createChatEventSink({
      queryClient: qc,
      streams: new ChatStreams(),
      clock: timer.clock,
      fetchMessage,
    });
    sink.start();

    timer.advance(CHAT_SILENCE_MS);
    await vi.waitFor(() => expect(fetchMessage).toHaveBeenCalledTimes(1));
    timer.advance(CHAT_SILENCE_MS - 1);
    expect(fetchMessage).toHaveBeenCalledTimes(1);
    timer.advance(1);
    await vi.waitFor(() => expect(fetchMessage).toHaveBeenCalledTimes(2));
    expect(qc.getQueryData(studioKeys.chatMessage(pending.id))).toEqual(complete);
    sink.dispose();
    qc.clear();
  });

  it('does not read a reply that is still streaming', async () => {
    const qc = new QueryClient();
    const streams = new ChatStreams();
    const pending = makeChatMessage({
      id: 'artist-active',
      chat_id: 'chat-1',
      role: 'artist',
      status: 'pending',
      position: 2,
      content: '',
    });
    qc.setQueryData(studioKeys.chatMessage(pending.id), pending);
    streams.delta({ chat_id: pending.chat_id, message_id: pending.id, seq: 1, text: 'part one' });
    const timer = makeClock();
    const fetchMessage = vi.fn().mockResolvedValue(undefined);
    const sink = createChatEventSink({
      queryClient: qc,
      streams,
      clock: timer.clock,
      fetchMessage,
    });
    sink.start();
    timer.advance(CHAT_SILENCE_MS - 1);
    streams.delta({ chat_id: pending.chat_id, message_id: pending.id, seq: 2, text: ' part two' });
    timer.advance(CHAT_SILENCE_MS - 1);
    expect(fetchMessage).not.toHaveBeenCalled();
    sink.dispose();
    qc.clear();
  });

  it('a tick with nothing due sends no request', async () => {
    const qc = new QueryClient();
    const timer = makeClock();
    const fetchMessage = vi.fn().mockResolvedValue(undefined);
    const sink = createChatEventSink({
      queryClient: qc,
      streams: new ChatStreams(),
      clock: timer.clock,
      fetchMessage,
    });
    sink.start();
    timer.advance(CHAT_WATCH_TICK_MS * 12);
    expect(fetchMessage).not.toHaveBeenCalled();
    sink.dispose();
    qc.clear();
  });

  it('query-cache events outside chat messages do not scan the cache', async () => {
    const qc = new QueryClient();
    const findAll = vi.spyOn(qc.getQueryCache(), 'findAll');
    const sink = createChatEventSink({ queryClient: qc, streams: new ChatStreams() });
    sink.start();
    await Promise.resolve();
    const scansAfterStartup = findAll.mock.calls.length;

    qc.setQueryData(['library', 'assets'], []);
    qc.setQueryData(['studio', 'artists'], []);

    expect(findAll).toHaveBeenCalledTimes(scansAfterStartup);
    sink.dispose();
    qc.clear();
  });

  it('dispose stops the watchdog', async () => {
    const qc = new QueryClient();
    const pending = makeChatMessage({
      id: 'artist-dispose',
      chat_id: 'chat-1',
      role: 'artist',
      status: 'pending',
      position: 2,
      content: '',
    });
    qc.setQueryData(studioKeys.chatMessage(pending.id), pending);
    const streams = new ChatStreams();
    const timer = makeClock();
    const fetchMessage = vi.fn().mockResolvedValue(undefined);
    const sink = createChatEventSink({
      queryClient: qc,
      streams,
      clock: timer.clock,
      fetchMessage,
    });
    sink.start();
    expect(timer.callbackCount()).toBe(1);
    sink.dispose();
    timer.advance(CHAT_WATCH_TICK_MS * 12);
    expect(fetchMessage).not.toHaveBeenCalled();
    expect(timer.callbackCount()).toBe(0);
    qc.clear();
  });

  it('reconciles pending replies immediately on connect and visible', async () => {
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
    await sink.reconcile('connected');
    expect(reads).toBe(0);
    qc.setQueryData(studioKeys.chatMessage(pending.id), pending);
    streams.delta({ chat_id: pending.chat_id, message_id: pending.id, seq: 1, text: 'partial' });
    await sink.reconcile('visible');
    expect(streams.view(pending.id)).toEqual({
      text: '',
      broken: false,
      terminal: null,
      streaming: false,
    });
    expect(reads).toBe(1);
    qc.setQueryData(studioKeys.chatMessage(pending.id), pending);
    await sink.reconcile('visible');
    expect(reads).toBe(2);
    qc.clear();
  });
});
