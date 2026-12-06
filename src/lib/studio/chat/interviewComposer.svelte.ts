import { messageLength, normalizeMessage } from './chatText';
import { CHAT_LIMITS } from './chatLimits';

export type ComposerKey = `new:${string}` | string;

interface PendingSend {
  readonly clientMessageId: string;
  readonly raw: string;
  readonly content: string;
  readonly chatId: string | null;
  readonly createdChat: boolean;
}

export class InterviewComposer {
  text = $state('');
  pending = $state.raw<PendingSend | null>(null);
  error = $state('');
  needsTopUp = $state(false);
  private retrySnapshot: PendingSend | null = null;

  begin(chatId: string | null = null): PendingSend | null {
    if (this.pending) return null;
    const raw = this.text;
    const content = normalizeMessage(raw);
    if (!content || messageLength(raw) > CHAT_LIMITS.message) return null;
    const snapshot =
      this.retrySnapshot?.raw === raw
        ? this.retrySnapshot
        : {
            clientMessageId: crypto.randomUUID(),
            raw,
            content,
            chatId,
            createdChat: false,
          };
    this.retrySnapshot = snapshot;
    this.pending = snapshot;
    this.error = '';
    this.needsTopUp = false;
    return snapshot;
  }

  settle(outcome: 'accepted' | 'failed'): void {
    const snapshot = this.pending;
    if (!snapshot) return;
    if (outcome === 'accepted') {
      if (this.text === snapshot.raw) this.text = '';
      this.retrySnapshot = null;
      this.error = '';
      this.needsTopUp = false;
    } else {
      this.retrySnapshot = snapshot;
    }
    this.pending = null;
  }

  attachChat(chatId: string): PendingSend {
    const current = this.pending;
    if (!current) throw new Error('Cannot attach a chat without a pending send.');
    const attached = { ...current, chatId, createdChat: true };
    this.pending = attached;
    if (this.retrySnapshot === current) this.retrySnapshot = attached;
    return attached;
  }

  setText(value: string): void {
    this.text = value;
    this.error = '';
    this.needsTopUp = false;
    if (this.retrySnapshot && this.retrySnapshot.raw !== value) this.retrySnapshot = null;
  }

  refill(question: string): boolean {
    if (this.text.length > 0) return false;
    this.setText(question);
    return true;
  }
}

// Registry containers are service lookup tables; composer values themselves hold Svelte state.
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const registry = new Map<string, Map<ComposerKey, InterviewComposer>>();

export function getInterviewComposer(userId: string, key: ComposerKey): InterviewComposer {
  let userComposers = registry.get(userId);
  if (!userComposers) {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    userComposers = new Map();
    registry.set(userId, userComposers);
  }
  let composer = userComposers.get(key);
  if (!composer) {
    composer = new InterviewComposer();
    userComposers.set(key, composer);
  }
  return composer;
}

export function rekeyInterviewComposer(userId: string, from: ComposerKey, to: string): void {
  const composers = registry.get(userId);
  const composer = composers?.get(from);
  if (!composers || !composer) return;
  composers.delete(from);
  if (!composers.has(to)) composers.set(to, composer);
}

export function clearInterviewComposersForUser(userId: string): void {
  registry.delete(userId);
}

export function clearAllInterviewComposersForTesting(): void {
  registry.clear();
}
