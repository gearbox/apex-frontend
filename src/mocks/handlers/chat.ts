import { http, HttpResponse } from 'msw';
import type { components } from '$lib/api/types';
import { makeChat, makeSendOut, type MockChat, type MockChatMessage } from '../factories/chat';
import { MOCK_BASE_URL as BASE } from '../config';

type MessageCreate = components['schemas']['MessageCreate'];
const chats = new Map<string, MockChat>();
const messages = new Map<string, MockChatMessage[]>();
const sends = new Map<
  string,
  Map<string, { content: string; pair: components['schemas']['SendOut'] }>
>();
let nextChat = 1;
let nextMessage = 1;

function apiError(status: number, error: string, message: string) {
  return HttpResponse.json({ error, message, status_code: status }, { status });
}

export function resetChatMockStore(): void {
  chats.clear();
  messages.clear();
  sends.clear();
  nextChat = 1;
  nextMessage = 1;
}

export const chatHandlers = [
  http.get(`${BASE}/v1/studio/artists/:artist_id/chats`, ({ params, request }) => {
    const artistId = String(params.artist_id);
    const url = new URL(request.url);
    const limit = Math.min(Number(url.searchParams.get('limit')) || 30, 50);
    const cursor = url.searchParams.get('cursor');
    const offset = cursor ? Number(cursor) : 0;
    const items = [...chats.values()]
      .filter((chat) => chat.artist_id === artistId)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id.localeCompare(a.id));
    const page = items.slice(offset, offset + limit);
    const hasMore = offset + page.length < items.length;
    return HttpResponse.json({
      items: page,
      limit,
      has_more: hasMore,
      next_cursor: hasMore ? String(offset + limit) : null,
    });
  }),
  http.post(`${BASE}/v1/studio/artists/:artist_id/chats`, async ({ params, request }) => {
    const artistId = String(params.artist_id);
    const body = (await request.json()) as { title: string };
    const chat = makeChat({
      id: `chat_mock_${nextChat++}`,
      artist_id: artistId,
      title: body.title,
      message_count: 0,
    });
    chats.set(chat.id, chat);
    messages.set(chat.id, []);
    sends.set(chat.id, new Map());
    return HttpResponse.json(chat, { status: 201 });
  }),
  http.get(`${BASE}/v1/studio/chats/:chat_id`, ({ params }) => {
    const chat = chats.get(String(params.chat_id));
    return chat ? HttpResponse.json(chat) : apiError(404, 'chat_not_found', 'Chat not found.');
  }),
  http.patch(`${BASE}/v1/studio/chats/:chat_id`, async ({ params, request }) => {
    const chatId = String(params.chat_id);
    const chat = chats.get(chatId);
    if (!chat) return apiError(404, 'chat_not_found', 'Chat not found.');
    const body = (await request.json()) as { title: string };
    const renamed = { ...chat, title: body.title };
    chats.set(chatId, renamed);
    return HttpResponse.json(renamed);
  }),
  http.delete(`${BASE}/v1/studio/chats/:chat_id`, ({ params }) => {
    const chatId = String(params.chat_id);
    if (!chats.has(chatId)) return apiError(404, 'chat_not_found', 'Chat not found.');
    chats.delete(chatId);
    messages.delete(chatId);
    sends.delete(chatId);
    return new HttpResponse(null, { status: 204 });
  }),
  http.get(`${BASE}/v1/studio/chats/:chat_id/messages`, ({ params, request }) => {
    const chatId = String(params.chat_id);
    if (!chats.has(chatId)) return apiError(404, 'chat_not_found', 'Chat not found.');
    const url = new URL(request.url);
    const limit = Math.min(Number(url.searchParams.get('limit')) || 30, 50);
    const rawBefore = url.searchParams.get('before');
    const before = rawBefore == null ? null : Number(rawBefore);
    if (before !== null && (!Number.isSafeInteger(before) || before < 1))
      return apiError(400, 'invalid_cursor', 'Invalid cursor.');
    const all = (messages.get(chatId) ?? [])
      .filter((message) => before === null || message.position < before)
      .sort((a, b) => b.position - a.position);
    const page = all.slice(0, limit);
    const hasMore = all.length > page.length;
    return HttpResponse.json({
      items: page,
      limit,
      has_more: hasMore,
      next_cursor: hasMore ? String(page.at(-1)?.position ?? '') : null,
    });
  }),
  http.post(`${BASE}/v1/studio/chats/:chat_id/messages`, async ({ params, request }) => {
    const chatId = String(params.chat_id);
    const chat = chats.get(chatId);
    if (!chat) return apiError(404, 'chat_not_found', 'Chat not found.');
    const body = (await request.json()) as MessageCreate;
    const actions = sends.get(chatId) ?? new Map();
    const previous = actions.get(body.client_message_id);
    if (previous) {
      return previous.content === body.content
        ? HttpResponse.json(previous.pair, { status: 202 })
        : apiError(409, 'idempotency_conflict', 'Message id was reused.');
    }
    const nextPosition = (messages.get(chatId)?.at(-1)?.position ?? 0) + 1;
    const pair = makeSendOut(
      chatId,
      { id: `chat_message_mock_${nextMessage++}`, position: nextPosition, content: body.content },
      { id: `chat_message_mock_${nextMessage++}`, position: nextPosition + 1 },
    );
    messages.set(chatId, [...(messages.get(chatId) ?? []), pair.user_message, pair.artist_message]);
    actions.set(body.client_message_id, { content: body.content, pair });
    sends.set(chatId, actions);
    chats.set(chatId, {
      ...chat,
      message_count: chat.message_count + 2,
      updated_at: new Date().toISOString(),
    });
    return HttpResponse.json(pair, { status: 202 });
  }),
  http.get(`${BASE}/v1/studio/chat-messages/:message_id`, ({ params }) => {
    const message = [...messages.values()].flat().find((item) => item.id === params.message_id);
    return message
      ? HttpResponse.json(message)
      : apiError(404, 'message_not_found', 'Message not found.');
  }),
];
