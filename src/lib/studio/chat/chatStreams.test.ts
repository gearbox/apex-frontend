import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ChatStreams,
  clearAllChatStreamsForTesting,
  clearChatStreamsForUser,
  getChatStreams,
} from './chatStreams.svelte';

afterEach(() => {
  vi.useRealTimers();
  clearAllChatStreamsForTesting();
});

describe('ChatStreams', () => {
  it('appends in order and ignores duplicate frames', () => {
    const streams = new ChatStreams();
    streams.delta({ chat_id: 'c', message_id: 'm', seq: 1, text: 'a' });
    streams.delta({ chat_id: 'c', message_id: 'm', seq: 1, text: 'duplicate' });
    streams.delta({ chat_id: 'c', message_id: 'm', seq: 2, text: 'b' });
    expect(streams.view('m')).toEqual({
      text: 'ab',
      broken: false,
      terminal: null,
      streaming: true,
    });
  });

  it.each([
    ['gap', [1, 3]],
    ['first frame after joining late', [2]],
  ])('%s drops partial text and marks the bubble broken', (_name, seqs) => {
    const streams = new ChatStreams();
    for (const seq of seqs)
      streams.delta({ chat_id: 'c', message_id: 'm', seq, text: String(seq) });
    expect(streams.view('m')).toEqual({ text: '', broken: true, terminal: null, streaming: false });
  });

  it('a reconnect breaks partial streams but keeps terminal entries', () => {
    const streams = new ChatStreams();
    streams.delta({ chat_id: 'c', message_id: 'm', seq: 1, text: 'partial' });
    streams.updated({ chat_id: 'c', message_id: 'done', status: 'complete', revision: 2 });
    streams.markAllBroken();
    expect(streams.view('m')).toEqual({ text: '', broken: true, terminal: null, streaming: false });
    expect(
      streams.updated({ chat_id: 'c', message_id: 'done', status: 'complete', revision: 2 }),
    ).toBe('none');
  });

  it('keeps an unknown terminal event until REST settles it', () => {
    const streams = new ChatStreams();
    expect(streams.updated({ chat_id: 'c', message_id: 'm', status: 'failed', revision: 2 })).toBe(
      'fetch',
    );
    expect(streams.view('m').broken).toBe(true);
    streams.settle('m');
    expect(streams.view('m')).toEqual({
      text: '',
      broken: false,
      terminal: null,
      streaming: false,
    });
  });

  it('a failed terminal drops partial text; a complete terminal keeps it', () => {
    const streams = new ChatStreams();
    streams.delta({ chat_id: 'c', message_id: 'm', seq: 1, text: 'Whole reply' });
    expect(
      streams.updated({ chat_id: 'c', message_id: 'm', status: 'complete', revision: 2 }),
    ).toBe('fetch');
    expect(streams.view('m')).toEqual({
      text: 'Whole reply',
      broken: false,
      terminal: 'complete',
      streaming: false,
    });

    streams.delta({ chat_id: 'c', message_id: 'failed', seq: 1, text: 'partial answer' });
    expect(
      streams.updated({ chat_id: 'c', message_id: 'failed', status: 'failed', revision: 2 }),
    ).toBe('fetch');
    expect(streams.view('failed')).toEqual({
      text: '',
      broken: true,
      terminal: 'failed',
      streaming: false,
    });
  });

  it('never mutates a stored entry', () => {
    vi.useFakeTimers();
    const streams = new ChatStreams();
    streams.delta({ chat_id: 'c', message_id: 'm', seq: 1, text: 'first' });
    const entries = (
      streams as unknown as {
        entries: Map<string, Readonly<{ text: string; seq: number; touchedAt: number }>>;
      }
    ).entries;
    const previous = entries.get('m')!;
    const previousTouchedAt = previous.touchedAt;
    vi.advanceTimersByTime(1);
    streams.delta({ chat_id: 'c', message_id: 'm', seq: 2, text: ' second' });
    expect(entries.get('m')).not.toBe(previous);
    expect(previous).toMatchObject({ text: 'first', seq: 1, touchedAt: previousTouchedAt });
  });

  it('expires untouched entries on the next write', () => {
    vi.useFakeTimers();
    const streams = new ChatStreams();
    streams.delta({ chat_id: 'c', message_id: 'old', seq: 1, text: 'x' });
    vi.advanceTimersByTime(10 * 60_000 + 1);
    streams.delta({ chat_id: 'c', message_id: 'new', seq: 1, text: 'y' });
    expect(streams.view('old').streaming).toBe(false);
    expect(streams.view('new').text).toBe('y');
  });

  it('caps entries at 32 and evicts terminal entries before live entries', () => {
    vi.useFakeTimers();
    const streams = new ChatStreams();
    streams.updated({ chat_id: 'c', message_id: 'terminal', status: 'complete', revision: 2 });
    vi.advanceTimersByTime(1);
    for (let i = 0; i < 32; i += 1) {
      streams.delta({ chat_id: 'c', message_id: `live-${i}`, seq: 1, text: 'x' });
      vi.advanceTimersByTime(1);
    }
    expect(streams.size).toBe(32);
    // The terminal entry is the preferred eviction victim; all live streams survive.
    expect(streams.view('live-0').streaming).toBe(true);
    expect(streams.view('live-31').streaming).toBe(true);
    // Reusing the old terminal revision means it was evicted; a new terminal update fetches.
    expect(
      streams.updated({ chat_id: 'c', message_id: 'terminal', status: 'complete', revision: 2 }),
    ).toBe('fetch');
  });

  it('isolates user registries and clears one user', () => {
    const a = getChatStreams('a');
    const b = getChatStreams('b');
    a.delta({ chat_id: 'c', message_id: 'm', seq: 1, text: 'a' });
    expect(getChatStreams('a')).toBe(a);
    expect(getChatStreams('b')).toBe(b);
    clearChatStreamsForUser('a');
    expect(getChatStreams('a')).not.toBe(a);
  });
});
