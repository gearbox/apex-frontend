import type { QueryClient } from '@tanstack/svelte-query';
import apiClient from '$lib/api/client';
import { ApiRequestError, parseApiError } from '$lib/api/errors';
import type { components } from '$lib/api/types';
import { studioKeys, studioScopes } from './studio';

export type ChatMemoryDraft = components['schemas']['MemoryDraftOut'];
type DraftSource = 'event' | 'rest';

function isNotFound(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status_code === 404;
}

function supersedes(incoming: number, known: number, source: DraftSource): boolean {
  return source === 'rest' ? incoming >= known : incoming > known;
}

export function memoryDraftQueryOptions(draftId: string) {
  return {
    queryKey: studioKeys.memoryDraft(draftId),
    enabled: Boolean(draftId),
    retry: (failureCount: number, error: unknown) => !isNotFound(error) && failureCount < 2,
    structuralSharing: (known: unknown, incoming: unknown) => {
      if (
        known &&
        typeof known === 'object' &&
        'revision' in known &&
        typeof known.revision === 'number' &&
        incoming &&
        typeof incoming === 'object' &&
        'revision' in incoming &&
        typeof incoming.revision === 'number' &&
        'id' in known &&
        'id' in incoming &&
        known.id === incoming.id &&
        known.revision > incoming.revision
      )
        return known;
      return incoming;
    },
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET('/v1/studio/memory-drafts/{draft_id}', {
        params: { path: { draft_id: draftId } },
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
  };
}

export function applyMemoryDraft(
  qc: QueryClient,
  draft: ChatMemoryDraft,
  source: DraftSource,
): ChatMemoryDraft {
  const key = studioKeys.memoryDraft(draft.id);
  const known = qc.getQueryData<ChatMemoryDraft>(key);
  const effective = !known || supersedes(draft.revision, known.revision, source) ? draft : known;
  if (!known || supersedes(draft.revision, known.revision, source)) qc.setQueryData(key, effective);
  return effective;
}

export async function fetchMemoryDraft(qc: QueryClient, draftId: string): Promise<ChatMemoryDraft> {
  const draft = await qc.fetchQuery({
    ...memoryDraftQueryOptions(draftId),
    staleTime: 0,
  });
  return applyMemoryDraft(qc, draft, 'rest');
}

export function pendingMemoryDrafts(qc: QueryClient): ChatMemoryDraft[] {
  const cache = qc.getQueryCache();
  if (typeof cache?.findAll !== 'function') return [];
  return cache.findAll({ queryKey: studioKeys.all }).flatMap((query) => {
    if (query.queryKey[1] !== 'memory-draft') return [];
    const draft = query.state.data as ChatMemoryDraft | undefined;
    return draft?.status === 'pending' ? [draft] : [];
  });
}

export async function refetchPendingMemoryDrafts(qc: QueryClient): Promise<void> {
  await Promise.all(
    pendingMemoryDrafts(qc).map((draft) => fetchMemoryDraft(qc, draft.id).catch(() => undefined)),
  );
}

export function requestMemoryDraftMutationOptions(qc: QueryClient, chatId: string) {
  return {
    mutationKey: studioKeys.chat(chatId),
    scope: { id: studioScopes.chat(chatId) },
    mutationFn: async ({
      messageId,
      idempotencyKey,
    }: {
      messageId: string;
      idempotencyKey: string;
    }) => {
      const { data, error, response } = await apiClient.POST(
        '/v1/studio/chat-messages/{message_id}/memory-draft',
        {
          params: {
            path: { message_id: messageId },
            header: { 'Idempotency-Key': idempotencyKey },
          },
        },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    onSuccess: (data: ChatMemoryDraft) => applyMemoryDraft(qc, data, 'rest'),
  };
}

export function removeMemoryDraftsForChat(qc: QueryClient, chatId: string): string[] {
  const removed: string[] = [];
  for (const query of qc.getQueryCache().findAll({ queryKey: studioKeys.all })) {
    if (query.queryKey[1] !== 'memory-draft') continue;
    const draft = query.state.data as ChatMemoryDraft | undefined;
    if (draft?.chat_id !== chatId || typeof query.queryKey[2] !== 'string') continue;
    removed.push(query.queryKey[2]);
    qc.removeQueries({ queryKey: studioKeys.memoryDraft(query.queryKey[2]), exact: true });
  }
  return removed;
}
