import type { components } from '$lib/api/types';
import { chatSendError } from './chatErrors';
import { deriveChatTitle } from './chatText';
import type { InterviewComposer } from './interviewComposer.svelte';
import * as m from '$paraglide/messages';

type Chat = components['schemas']['ChatOut'];
type MessageCreate = components['schemas']['MessageCreate'];

interface SendDeps {
  artistId: string;
  chatId?: string | null;
  createChat: (title: string) => Promise<Chat>;
  sendMessage: (chatId: string, body: MessageCreate) => Promise<unknown>;
  onChatCreated: (chat: Chat) => void;
  isCurrent: () => boolean;
  notify: (message: string) => void;
  chatTitle?: string;
}

export async function sendInterviewMessage(
  composer: InterviewComposer,
  deps: SendDeps,
): Promise<void> {
  const snap = composer.begin(deps.chatId ?? null);
  if (!snap) return;
  let chatTitle = deps.chatTitle ?? '';
  try {
    if (snap.chatId === null) {
      const chat = await deps.createChat(deriveChatTitle(snap.raw));
      snap.chatId = chat.id;
      snap.createdChat = true;
      chatTitle = chat.title;
      deps.onChatCreated(chat);
    }
    await deps.sendMessage(snap.chatId, {
      client_message_id: snap.clientMessageId,
      content: snap.content,
    });
    composer.settle('accepted');
  } catch (error) {
    const message = chatSendError(error);
    if (deps.isCurrent()) {
      composer.error = message;
      composer.settle('failed');
    } else {
      deps.notify(
        chatTitle ? m.studio_chat_late_send_error({ title: chatTitle, error: message }) : message,
      );
      composer.settle('failed');
    }
  }
}
