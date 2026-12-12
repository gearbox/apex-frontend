import { MemoryDraft } from '$lib/studio/MemoryDraft.svelte';
import type { MemoryFields } from '$lib/studio/memoryDraft';
import type { ChatMemoryDraft } from '$lib/queries/chatMemoryDrafts';

export type DraftPhase =
  'requesting' | 'waiting' | 'drafting' | 'form' | 'saving' | 'saved' | 'failed';

export class ChatMemoryDraftFlow {
  phase = $state<DraftPhase>('requesting');
  key = $state<string>(crypto.randomUUID());
  draftId = $state<string | null>(null);
  form = $state<MemoryDraft | null>(null);
  manualForm = $state<MemoryDraft | null>(null);
  linked = $state(true);
  requestPromise: Promise<ChatMemoryDraft> | null = null;

  constructor(
    readonly messageId: string,
    readonly chatId: string,
    readonly artistId: string,
  ) {}

  newAttempt(): void {
    this.key = crypto.randomUUID();
    this.draftId = null;
    this.form = null;
    this.linked = true;
    this.phase = 'requesting';
  }

  fillFromDraft(fields: MemoryFields): void {
    if (this.form !== null) return;
    this.form = new MemoryDraft('create', fields);
    this.phase = 'form';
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
