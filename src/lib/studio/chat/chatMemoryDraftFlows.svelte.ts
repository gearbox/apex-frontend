import type { components } from '$lib/api/types';
import { ApiRequestError } from '$lib/api/errors';
import { MemoryDraft } from '$lib/studio/MemoryDraft.svelte';
import { todayLocalIsoDate, type MemoryFormPayload } from '$lib/studio/memoryDraft';
import type { ChatMemoryDraft } from '$lib/queries/chatMemoryDrafts';

type DraftPhase = 'requesting' | 'waiting' | 'drafting' | 'form' | 'saving' | 'saved' | 'failed';
type ManualPhase = 'idle' | 'form' | 'saving';

interface DraftRequestDeps {
  request(vars: { messageId: string; idempotencyKey: string }): Promise<ChatMemoryDraft>;
}

export interface MemorySaveDeps {
  create(vars: { artistId: string; body: components['schemas']['MemoryCreate'] }): Promise<unknown>;
}

type SaveOutcome = 'saved' | 'failed' | 'busy';

export class ChatMemoryDraftFlow {
  // AI draft state
  phase = $state<DraftPhase>('requesting');
  key = $state(crypto.randomUUID());
  draftId = $state<string | null>(null);
  form = $state<MemoryDraft | null>(null);
  linkDropped = $state(false);
  aiError = $state<unknown>(null);

  // Manual form state is independent from the AI draft.
  manualPhase = $state<ManualPhase>('idle');
  manualForm = $state<MemoryDraft | null>(null);
  manualError = $state<unknown>(null);

  private requestPromise: Promise<void> | null = null;

  constructor(
    readonly messageId: string,
    readonly chatId: string,
    readonly artistId: string,
  ) {}

  /** The only server → flow mapping. Returns false for drafts from a superseded attempt. */
  adoptDraft(draft: ChatMemoryDraft): boolean {
    if (this.draftId !== null && this.draftId !== draft.id) {
      if (this.phase !== 'failed') return false;
      this.form = null;
      this.linkDropped = false;
      this.aiError = null;
      this.phase = 'requesting';
    }

    this.draftId = draft.id;

    if (this.phase === 'saving' || this.phase === 'saved') return true;

    if (draft.status === 'pending') {
      if (this.phase === 'requesting' || this.phase === 'waiting') this.phase = 'drafting';
      return true;
    }

    if (draft.status === 'complete' && draft.draft) {
      this.form ??= new MemoryDraft('create', {
        ...draft.draft,
        occurred_on: todayLocalIsoDate(),
        salience: 3,
      });
      this.phase = 'form';
      return true;
    }

    if (draft.status === 'failed') this.phase = 'failed';
    return true;
  }

  /** Requests a server draft once per flow, even if the owning sheet closes mid-request. */
  request(deps: DraftRequestDeps): Promise<void> {
    if (this.requestPromise) return this.requestPromise;
    if (this.phase !== 'requesting' || this.draftId !== null) return Promise.resolve();

    const pending = Promise.resolve().then(async () => {
      try {
        const draft = await deps.request({ messageId: this.messageId, idempotencyKey: this.key });
        this.adoptDraft(draft);
      } catch (error) {
        if (
          error instanceof ApiRequestError &&
          error.status_code === 409 &&
          error.error === 'memory_draft_in_progress'
        ) {
          if (this.phase === 'requesting') this.phase = 'waiting';
        } else if (this.phase === 'requesting') {
          this.aiError = error;
          this.phase = 'failed';
        }
      } finally {
        if (this.requestPromise === pending) this.requestPromise = null;
      }
    });
    this.requestPromise = pending;
    return pending;
  }

  /** Retries a failed request with its existing idempotency key. */
  retryRequest(): void {
    if (this.phase !== 'failed' || this.draftId !== null) return;
    this.aiError = null;
    this.phase = 'requesting';
  }

  newAttempt(): void {
    if (this.phase !== 'failed') return;
    this.key = crypto.randomUUID();
    this.draftId = null;
    this.form = null;
    this.aiError = null;
    this.linkDropped = false;
    this.phase = 'requesting';
  }

  dropLink(): void {
    this.linkDropped = true;
  }

  openManual(source: { content: string }): void {
    if (this.manualPhase !== 'idle') return;
    const form = new MemoryDraft('create');
    form.setBody(source.content);
    this.manualForm = form;
    this.manualError = null;
    this.manualPhase = 'form';
  }

  async saveDraft(payload: MemoryFormPayload, deps: MemorySaveDeps): Promise<SaveOutcome> {
    if (this.phase === 'saving') return 'busy';
    if (this.phase !== 'form' || !this.form) return 'failed';

    const body: components['schemas']['MemoryCreate'] = {
      title: payload.title,
      body: payload.body,
      ...(payload.occurred_on ? { occurred_on: payload.occurred_on } : {}),
      themes: [...payload.themes],
      imagery: [...payload.imagery],
      salience: payload.salience,
      ...(this.draftId && !this.linkDropped ? { from_draft_id: this.draftId } : {}),
    };
    this.aiError = null;
    this.phase = 'saving';
    try {
      await deps.create({ artistId: this.artistId, body });
      this.phase = 'saved';
      return 'saved';
    } catch (error) {
      this.aiError = error;
      this.phase = 'form';
      return 'failed';
    }
  }

  async saveManual(payload: MemoryFormPayload, deps: MemorySaveDeps): Promise<SaveOutcome> {
    if (this.manualPhase === 'saving') return 'busy';
    if (this.manualPhase !== 'form' || !this.manualForm) return 'failed';

    const body: components['schemas']['MemoryCreate'] = {
      title: payload.title,
      body: payload.body,
      ...(payload.occurred_on ? { occurred_on: payload.occurred_on } : {}),
      themes: [...payload.themes],
      imagery: [...payload.imagery],
      salience: payload.salience,
    };
    this.manualError = null;
    this.manualPhase = 'saving';
    try {
      await deps.create({ artistId: this.artistId, body });
      this.manualForm = null;
      this.manualPhase = 'idle';
      return 'saved';
    } catch (error) {
      this.manualError = error;
      this.manualPhase = 'form';
      return 'failed';
    }
  }
}

// The registry is an identity lookup; Svelte state lives inside each flow instance.
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const flowsByUser = new Map<string, Map<string, ChatMemoryDraftFlow>>();

export function getMemoryDraftFlow(
  userId: string,
  identity: { messageId: string; chatId: string; artistId: string },
): ChatMemoryDraftFlow {
  let userFlows = flowsByUser.get(userId);
  if (!userFlows) {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    userFlows = new Map();
    flowsByUser.set(userId, userFlows);
  }
  let flow = userFlows.get(identity.messageId);
  if (!flow) {
    flow = new ChatMemoryDraftFlow(identity.messageId, identity.chatId, identity.artistId);
    userFlows.set(identity.messageId, flow);
  }
  return flow;
}

export function findFlow(userId: string, messageId: string): ChatMemoryDraftFlow | undefined {
  return flowsByUser.get(userId)?.get(messageId);
}

export function attachWaitingFlow(
  userId: string,
  sourceMessageId: string,
  draftId: string,
): boolean {
  const flow = findFlow(userId, sourceMessageId);
  if (!flow || flow.phase !== 'waiting' || flow.draftId !== null) return false;
  flow.draftId = draftId;
  flow.phase = 'drafting';
  return true;
}

export function dropMemoryDraftFlowsForChat(chatId: string): void {
  for (const [userId, userFlows] of flowsByUser) {
    for (const [messageId, flow] of userFlows) {
      if (flow.chatId === chatId) userFlows.delete(messageId);
    }
    if (userFlows.size === 0) flowsByUser.delete(userId);
  }
}

export function clearMemoryDraftFlowsForUser(userId: string): void {
  flowsByUser.delete(userId);
}

export function clearAllMemoryDraftFlowsForTesting(): void {
  flowsByUser.clear();
}
