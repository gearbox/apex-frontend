import { SvelteMap } from 'svelte/reactivity';

interface ChatStreamDelta {
  chat_id: string;
  message_id: string;
  seq: number;
  text: string;
}

interface ChatStreamUpdate {
  chat_id: string;
  message_id: string;
  status: 'pending' | 'complete' | 'failed';
  revision: number;
}

interface StreamEntry {
  chatId: string;
  text: string;
  seq: number;
  broken: boolean;
  terminal: 'complete' | 'failed' | null;
  revision: number;
  touchedAt: number;
}

const MAX_ENTRIES = 32;
const EXPIRY_MS = 10 * 60_000;

export class ChatStreams {
  private readonly entries = new SvelteMap<string, Readonly<StreamEntry>>();
  version = $state(0);

  delta(payload: ChatStreamDelta): void {
    this.prune();
    const now = Date.now();
    const entry = this.entries.get(payload.message_id);
    if (!entry) {
      this.makeRoom();
      this.entries.set(payload.message_id, {
        chatId: payload.chat_id,
        text: payload.seq === 1 ? payload.text : '',
        seq: payload.seq === 1 ? 1 : 0,
        broken: payload.seq > 1,
        terminal: null,
        revision: 0,
        touchedAt: now,
      });
      this.version += 1;
      return;
    }
    if (entry.terminal || entry.broken || payload.chat_id !== entry.chatId) {
      this.entries.set(payload.message_id, { ...entry, touchedAt: now });
      return;
    }
    if (payload.seq <= entry.seq) {
      this.entries.set(payload.message_id, { ...entry, touchedAt: now });
      return;
    }
    if (payload.seq === entry.seq + 1) {
      this.entries.set(payload.message_id, {
        ...entry,
        seq: payload.seq,
        text: entry.text + payload.text,
        touchedAt: now,
      });
      this.version += 1;
      return;
    }
    this.entries.set(payload.message_id, { ...entry, broken: true, text: '', touchedAt: now });
    this.version += 1;
  }

  updated(payload: ChatStreamUpdate): 'fetch' | 'none' {
    this.prune();
    const now = Date.now();
    let entry = this.entries.get(payload.message_id);
    if (!entry) {
      this.makeRoom();
      entry = {
        chatId: payload.chat_id,
        text: '',
        seq: 0,
        broken: false,
        terminal: null,
        revision: 0,
        touchedAt: now,
      };
    }
    if (payload.chat_id !== entry.chatId || payload.revision <= entry.revision) return 'none';
    const updated = { ...entry, revision: payload.revision, touchedAt: now };
    if (payload.status === 'complete' || payload.status === 'failed') {
      // Contract §13 (line 77) says a newer revision drops partial text and reloads via GET.
      // A complete stream is the exception: it already contains the final text, avoiding flicker.
      this.entries.set(
        payload.message_id,
        payload.status === 'failed'
          ? { ...updated, terminal: 'failed', text: '', broken: true }
          : { ...updated, terminal: 'complete' },
      );
      this.version += 1;
      return 'fetch';
    }
    this.entries.set(payload.message_id, updated);
    this.version += 1;
    return 'none';
  }

  markAllBroken(): void {
    for (const [id, entry] of this.entries) {
      if (entry.terminal) continue;
      this.entries.set(id, { ...entry, text: '', broken: true, touchedAt: Date.now() });
      this.version += 1;
    }
  }

  settle(messageId: string): void {
    if (this.entries.delete(messageId)) this.version += 1;
  }

  view(messageId: string): {
    text: string;
    broken: boolean;
    terminal: 'complete' | 'failed' | null;
    streaming: boolean;
  } {
    const entry = this.entries.get(messageId);
    if (!entry) return { text: '', broken: false, terminal: null, streaming: false };
    return {
      text: entry.text,
      broken: entry.broken,
      terminal: entry.terminal,
      streaming: entry.seq > 0 && !entry.broken && !entry.terminal,
    };
  }

  lastActivity(messageId: string): number | undefined {
    return this.entries.get(messageId)?.touchedAt;
  }

  terminalMessageIds(): string[] {
    return [...this.entries.entries()]
      .filter(([, entry]) => entry.terminal !== null)
      .map(([id]) => id);
  }

  dropChat(chatId: string): void {
    for (const [id, entry] of this.entries) {
      if (entry.chatId === chatId) this.entries.delete(id);
    }
    this.version += 1;
  }

  get size(): number {
    return this.entries.size;
  }

  private prune(): void {
    const cutoff = Date.now() - EXPIRY_MS;
    for (const [id, entry] of this.entries) {
      if (entry.touchedAt < cutoff) this.entries.delete(id);
    }
  }

  private makeRoom(): void {
    if (this.entries.size < MAX_ENTRIES) return;
    const entries = [...this.entries.entries()];
    const victim =
      entries
        .filter(([, entry]) => entry.terminal)
        .sort((a, b) => a[1].touchedAt - b[1].touchedAt)[0] ??
      entries.sort((a, b) => a[1].touchedAt - b[1].touchedAt)[0];
    if (victim) this.entries.delete(victim[0]);
  }
}

// A per-user service registry, not UI state; individual ChatStreams entries use SvelteMap.
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const registry = new Map<string, ChatStreams>();

export function getChatStreams(userId: string): ChatStreams {
  let streams = registry.get(userId);
  if (!streams) {
    streams = new ChatStreams();
    registry.set(userId, streams);
  }
  return streams;
}

export function clearChatStreamsForUser(userId: string): void {
  registry.delete(userId);
}

export function dropChatStreamsForChat(chatId: string): void {
  for (const streams of registry.values()) streams.dropChat(chatId);
}

export function clearAllChatStreamsForTesting(): void {
  registry.clear();
}
