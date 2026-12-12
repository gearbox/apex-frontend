import type { QueryClient } from '@tanstack/svelte-query';
import { get } from 'svelte/store';
import type { ChatMemoryDraft } from '$lib/queries/chatMemoryDrafts';
import { artistQueryOptions } from '$lib/queries/studio';
import { chatQueryOptions } from '$lib/queries/studioChat';
import {
  activityStore,
  type ActivityAddResult,
  type ActivityMemoryDraftEntry,
  type ActivityStore,
} from '$lib/activity/activityStore';
import { addToast } from '$lib/stores/toasts';
import { visibleMemoryDraft } from '$lib/stores/visibleMemoryDraft';
import { getCurrentUser } from '$lib/stores/auth';
import { artistInterviewChat } from '$lib/studio/paths';
import * as m from '$paraglide/messages';

export async function announceTerminalMemoryDraft(
  draft: ChatMemoryDraft,
  deps: {
    activity: ActivityStore;
    toast: typeof addToast;
    userId: string | null;
    visibleDraft: () => string | null;
    resolveChat: (chatId: string) => Promise<{ artistId: string; artistName: string } | null>;
    isSessionCurrent: () => boolean;
  },
): Promise<void> {
  if (draft.status !== 'complete' && draft.status !== 'failed') return;
  if (!deps.userId) return;
  let resolved: { artistId: string; artistName: string } | null = null;
  try {
    resolved = await deps.resolveChat(draft.chat_id);
  } catch {
    // Keep an unlinked Activity row if the chat was deleted before resolution.
  }
  if (!deps.isSessionCurrent()) return;
  const isVisible = deps.visibleDraft() === draft.id;
  const status: ActivityMemoryDraftEntry['status'] =
    draft.status === 'complete' ? 'succeeded' : 'failed';
  const artistName = resolved?.artistName ?? m.activity_memory_draft_unknown_artist();
  const entry = {
    id: `memory_draft:${draft.id}`,
    kind: 'memory_draft' as const,
    at: new Date().toISOString(),
    read: isVisible,
    draftId: draft.id,
    chatId: draft.chat_id,
    artistId: resolved?.artistId ?? '',
    artistName,
    status,
  };
  const result: ActivityAddResult = deps.activity.add(deps.userId, entry);
  if (result === 'duplicate' || isVisible) return;

  const href = resolved
    ? `${artistInterviewChat(resolved.artistId, draft.chat_id)}?memory_draft=${encodeURIComponent(draft.id)}`
    : undefined;
  deps.toast({
    type: status === 'succeeded' ? 'success' : 'error',
    message:
      status === 'succeeded'
        ? m.activity_memory_draft_toast_ready({ artist: artistName })
        : m.activity_memory_draft_toast_failed({ artist: artistName }),
    ...(href ? { action: { label: m.activity_suno_open(), href } } : {}),
  });
}

export function announceMemoryDraftForApp(
  draft: ChatMemoryDraft,
  queryClient: QueryClient,
  userId: string | null,
): Promise<void> {
  return announceTerminalMemoryDraft(draft, {
    activity: activityStore,
    toast: addToast,
    userId,
    visibleDraft: () =>
      typeof document !== 'undefined' && document.visibilityState === 'visible'
        ? get(visibleMemoryDraft)
        : null,
    resolveChat: async (chatId) => {
      const chat = await queryClient.fetchQuery(chatQueryOptions(chatId));
      const artist = await queryClient.fetchQuery(artistQueryOptions(chat.artist_id));
      return { artistId: artist.id, artistName: artist.name };
    },
    isSessionCurrent: () => getCurrentUser()?.id === userId,
  });
}
