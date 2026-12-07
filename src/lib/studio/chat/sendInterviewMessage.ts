import type { components } from '$lib/api/types';
import { chatSendError, isNotEnoughTokens } from './chatErrors';
import { deriveChatTitle } from './chatText';
import type { InterviewComposer } from './interviewComposer.svelte';
import * as m from '$paraglide/messages';

type Chat = components['schemas']['ChatOut'];
type MessageCreate = components['schemas']['MessageCreate'];

interface SendDeps {
  artistId: string;
  chatId?: string | null;
  createChat: (title: string) => Promise<Chat>;
  sendMessage: (
    chatId: string,
    body: MessageCreate,
    options: { createdChat: boolean },
  ) => Promise<unknown>;
  onChatCreated: (chat: Chat) => void;
  isCurrent: () => boolean;
  notify: (message: string) => void;
  chatTitle?: string;
}

export async function sendInterviewMessage(
  composer: InterviewComposer,
  deps: SendDeps,
): Promise<void> {
  let snap = composer.begin(deps.chatId ?? null);
  if (!snap) return;
  let chatTitle = deps.chatTitle ?? '';
  let chatId = snap.chatId;
  try {
    if (chatId === null) {
      const chat = await deps.createChat(deriveChatTitle(snap.raw));
      snap = composer.attachChat(chat.id);
      chatId = chat.id;
      chatTitle = chat.title;
      deps.onChatCreated(chat);
    }
    await deps.sendMessage(
      chatId,
      {
        client_message_id: snap.clientMessageId,
        content: snap.content,
      },
      { createdChat: snap.createdChat },
    );
    composer.settle('accepted');
  } catch (error) {
    const message = chatSendError(error);
    if (deps.isCurrent()) {
      composer.error = message;
      composer.needsTopUp = isNotEnoughTokens(error);
      composer.settle('failed');
    } else {
      deps.notify(
        chatTitle ? m.studio_chat_late_send_error({ title: chatTitle, error: message }) : message,
      );
      composer.settle('failed');
    }
  }
}
