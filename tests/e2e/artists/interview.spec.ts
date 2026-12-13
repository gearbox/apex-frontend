import { test, expect } from '../fixtures/auth.fixture';
import type { Page, Route } from '@playwright/test';
import { jsonRoute } from '../helpers/api';
import { expectNoSeriousAxeViolations } from '../helpers/accessibility';
import {
  makeProjectProfile,
  makeTrack,
  makeTrackDetail,
} from '../../../src/mocks/factories/studio';

const product = {
  product: 'synthara',
  display_name: 'Synthara',
  age_gate: 'none',
  allowed_auth_methods: ['email_password'],
  content_rating: 'sfw',
  payment_providers: ['stripe'],
};
const artist = {
  id: 'artist-interview',
  name: 'Mira Vale',
  persona: 'A songwriter who remembers every room.',
  voice_notes: null,
  default_language: 'en',
  aesthetic_references: [],
  style_tags: ['dream pop'],
  global_avoid: [],
  performer_cast_member_id: null,
  suno_voice_id: null,
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
};

type Chat = {
  id: string;
  artist_id: string;
  title: string;
  message_count: number;
  created_at: string;
  updated_at: string;
};
type Message = {
  id: string;
  chat_id: string;
  position: number;
  role: 'user' | 'artist';
  status: 'pending' | 'complete' | 'failed';
  content: string;
  truncated: boolean;
  memory_ids_used: string[];
  error_code: string | null;
  revision: number;
  created_at: string;
  finished_at: string | null;
};
type MemoryDraft = {
  id: string;
  chat_id: string;
  source_message_id: string;
  status: 'pending' | 'complete' | 'failed';
  draft: { title: string; body: string; themes: string[]; imagery: string[] } | null;
  error_code: string | null;
  revision: number;
  created_at: string;
  finished_at: string | null;
};

function makeChat(overrides: Partial<Chat> = {}): Chat {
  const now = new Date().toISOString();
  return {
    id: 'chat-interview-1',
    artist_id: artist.id,
    title: 'A question',
    message_count: 0,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function makeMessage(chatId: string, overrides: Partial<Message> = {}): Message {
  return {
    id: 'message-1',
    chat_id: chatId,
    position: 1,
    role: 'user',
    status: 'complete',
    content: 'What do you remember?',
    truncated: false,
    memory_ids_used: [],
    error_code: null,
    revision: 1,
    created_at: new Date().toISOString(),
    finished_at: new Date().toISOString(),
    ...overrides,
  };
}

async function wireInterviewApi(
  page: Page,
  opts: {
    chatListStatus?: number;
    failReply?: boolean;
    messagePages?: Message[][];
    pendingMemoryDraft?: boolean;
    memoryCreateDelayMs?: number;
  } = {},
) {
  const chats = new Map<string, Chat>();
  const messages = new Map<string, Message[]>();
  const memoryDrafts = new Map<string, MemoryDraft>();
  const draftRequests: { messageId: string; key: string | null }[] = [];
  const memoryCreates: Record<string, unknown>[] = [];
  const ideaProject = makeProjectProfile({
    library_project_id: 'idea-project',
    name: 'Mira’s songs',
    artist_id: artist.id,
    track_count: 1,
  });
  const ideaTrack = makeTrack({
    id: 'idea-track',
    library_project_id: ideaProject.library_project_id,
    title: 'Rain Song',
  });
  let nextChat = 1;
  let deleteBusyOnce = false;
  let sendStatus: number | null = null;
  await page.route('**/v1/auth/product-info', jsonRoute(product));
  await page.route('**/v1/studio/**', async (route: Route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    if (path === '/v1/studio/artists' && method === 'GET')
      return jsonRoute({ items: [artist], limit: 50, has_more: false, next_cursor: null })(route);
    if (path === `/v1/studio/artists/${artist.id}` && method === 'GET')
      return jsonRoute(artist)(route);
    if (path === '/v1/studio/projects' && method === 'GET')
      return jsonRoute({ items: [ideaProject], limit: 30, has_more: false, next_cursor: null })(
        route,
      );
    if (path === `/v1/studio/projects/${ideaProject.library_project_id}` && method === 'GET')
      return jsonRoute(ideaProject)(route);
    if (path === `/v1/studio/projects/${ideaProject.library_project_id}/tracks` && method === 'GET')
      return jsonRoute([ideaTrack])(route);
    if (path === `/v1/studio/tracks/${ideaTrack.id}` && method === 'GET')
      return jsonRoute(makeTrackDetail(ideaTrack))(route);
    if (path === `/v1/studio/tracks/${ideaTrack.id}/runs` && method === 'GET')
      return jsonRoute({ items: [], limit: 10, has_more: false, next_cursor: null })(route);
    if (path === `/v1/studio/artists/${artist.id}/memories` && method === 'GET')
      return jsonRoute({ items: [], limit: 50, has_more: false, next_cursor: null })(route);
    if (path === `/v1/studio/artists/${artist.id}/chats` && method === 'GET') {
      if (opts.chatListStatus === 404)
        return jsonRoute({ error: 'not_found', message: 'off', status_code: 404 }, 404)(route);
      const items = [...chats.values()].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      return jsonRoute({ items, limit: 30, has_more: false, next_cursor: null })(route);
    }
    if (path === `/v1/studio/artists/${artist.id}/chats` && method === 'POST') {
      const body = request.postDataJSON() as { title: string };
      const chat = makeChat({ id: `chat-interview-${nextChat++}`, title: body.title });
      chats.set(chat.id, chat);
      messages.set(chat.id, []);
      return jsonRoute(chat, 201)(route);
    }
    const chatPath = path.match(/^\/v1\/studio\/chats\/([^/]+)$/u);
    if (chatPath && method === 'GET') {
      const chat = chats.get(chatPath[1]);
      return chat
        ? jsonRoute(chat)(route)
        : jsonRoute({ error: 'chat_not_found', message: 'missing', status_code: 404 }, 404)(route);
    }
    if (chatPath && method === 'PATCH') {
      const chat = chats.get(chatPath[1]);
      if (!chat)
        return jsonRoute(
          { error: 'chat_not_found', message: 'missing', status_code: 404 },
          404,
        )(route);
      const updated = { ...chat, title: (request.postDataJSON() as { title: string }).title };
      chats.set(chat.id, updated);
      return jsonRoute(updated)(route);
    }
    if (chatPath && method === 'DELETE') {
      if (deleteBusyOnce) {
        deleteBusyOnce = false;
        return jsonRoute({ error: 'chat_busy', message: 'busy', status_code: 409 }, 409)(route);
      }
      chats.delete(chatPath[1]);
      messages.delete(chatPath[1]);
      return route.fulfill({ status: 204 });
    }
    const messageList = path.match(/^\/v1\/studio\/chats\/([^/]+)\/messages$/u);
    if (messageList && method === 'GET') {
      const items = messages.get(messageList[1]) ?? [];
      const cursor = new URL(request.url()).searchParams.get('before');
      if (opts.messagePages && cursor) {
        const pageItems = opts.messagePages[1] ?? [];
        return jsonRoute({ items: pageItems, limit: 30, has_more: false, next_cursor: null })(
          route,
        );
      }
      const pageItems =
        opts.messagePages?.[0] ?? [...items].sort((a, b) => b.position - a.position);
      return jsonRoute({
        items: pageItems,
        limit: 30,
        has_more: Boolean(opts.messagePages?.[1]),
        next_cursor: opts.messagePages?.[1] ? '2' : null,
      })(route);
    }
    if (messageList && method === 'POST') {
      if (sendStatus)
        return jsonRoute(
          { error: 'insufficient_tokens', message: 'no tokens', status_code: sendStatus },
          sendStatus,
        )(route);
      const chatId = messageList[1];
      const body = request.postDataJSON() as { client_message_id: string; content: string };
      const question = makeMessage(chatId, {
        id: 'user-message',
        position: 1,
        content: body.content,
      });
      const reply = makeMessage(chatId, {
        id: 'artist-message',
        position: 2,
        role: 'artist',
        status: opts.failReply ? 'failed' : 'pending',
        content: '',
        error_code: opts.failReply ? 'content_policy_refused' : null,
        revision: opts.failReply ? 2 : 1,
        finished_at: opts.failReply ? new Date().toISOString() : null,
      });
      messages.set(chatId, [question, reply]);
      const chat = chats.get(chatId);
      if (chat)
        chats.set(chatId, { ...chat, message_count: 2, updated_at: new Date().toISOString() });
      return jsonRoute({ user_message: question, artist_message: reply }, 202)(route);
    }
    const memoryDraftRequest = path.match(/^\/v1\/studio\/chat-messages\/([^/]+)\/memory-draft$/u);
    if (memoryDraftRequest && method === 'POST') {
      const messageId = memoryDraftRequest[1];
      draftRequests.push({ messageId, key: request.headers()['idempotency-key'] ?? null });
      const source = [...messages.values()].flat().find((item) => item.id === messageId);
      if (!source || source.status !== 'complete')
        return jsonRoute(
          { error: 'message_not_complete', message: 'not complete', status_code: 422 },
          422,
        )(route);
      const draft: MemoryDraft = {
        id: `memory-draft-${memoryDrafts.size + 1}`,
        chat_id: source.chat_id,
        source_message_id: source.id,
        status: opts.pendingMemoryDraft ? 'pending' : 'complete',
        draft: opts.pendingMemoryDraft
          ? null
          : {
              title: 'A room in the rain',
              body: source.content,
              themes: ['memory'],
              imagery: ['rain'],
            },
        error_code: null,
        revision: opts.pendingMemoryDraft ? 1 : 2,
        created_at: new Date().toISOString(),
        finished_at: opts.pendingMemoryDraft ? null : new Date().toISOString(),
      };
      memoryDrafts.set(draft.id, draft);
      return jsonRoute(draft, 202)(route);
    }
    const memoryDraftPath = path.match(/^\/v1\/studio\/memory-drafts\/([^/]+)$/u);
    if (memoryDraftPath && method === 'GET') {
      const draft = memoryDrafts.get(memoryDraftPath[1]);
      return draft
        ? jsonRoute(draft)(route)
        : jsonRoute(
            { error: 'memory_draft_not_found', message: 'missing', status_code: 404 },
            404,
          )(route);
    }
    if (path === `/v1/studio/artists/${artist.id}/memories` && method === 'POST') {
      memoryCreates.push(request.postDataJSON() as Record<string, unknown>);
      if (opts.memoryCreateDelayMs)
        await new Promise((resolve) => setTimeout(resolve, opts.memoryCreateDelayMs));
      return jsonRoute({ id: 'memory-saved', artist_id: artist.id, origin: 'user' }, 201)(route);
    }
    const messageDetail = path.match(/^\/v1\/studio\/chat-messages\/([^/]+)$/u);
    if (messageDetail && method === 'GET') {
      const found = [...messages.values()].flat().find((item) => item.id === messageDetail[1]);
      if (!found)
        return jsonRoute(
          { error: 'message_not_found', message: 'missing', status_code: 404 },
          404,
        )(route);
      if (found.status === 'pending') {
        const complete = {
          ...found,
          status: 'complete' as const,
          content: 'I remember the small room and the rain.',
          revision: 2,
          finished_at: new Date().toISOString(),
        };
        messages.set(
          found.chat_id,
          (messages.get(found.chat_id) ?? []).map((item) =>
            item.id === found.id ? complete : item,
          ),
        );
        return jsonRoute(complete)(route);
      }
      return jsonRoute(found)(route);
    }
    return route.continue();
  });
  return {
    chats,
    messages,
    draftRequests,
    memoryCreates,
    completeDraft: (draftId: string) => {
      const pending = memoryDrafts.get(draftId);
      if (!pending) throw new Error(`Unknown draft ${draftId}`);
      const complete: MemoryDraft = {
        ...pending,
        status: 'complete',
        draft: {
          title: 'A room in the rain',
          body:
            messages.get(pending.chat_id)?.find((item) => item.id === pending.source_message_id)
              ?.content ?? '',
          themes: ['memory'],
          imagery: ['rain'],
        },
        revision: pending.revision + 1,
        finished_at: new Date().toISOString(),
      };
      memoryDrafts.set(draftId, complete);
      return complete;
    },
    setDeleteBusyOnce: () => (deleteBusyOnce = true),
    setSendStatus: (status: number | null) => (sendStatus = status),
  };
}

async function openChatAction(page: Page, label: 'Rename' | 'Delete'): Promise<void> {
  const moreOptions = page
    .locator('header[class~="md:hidden"]')
    .getByRole('button', { name: 'More' });
  if (await moreOptions.isVisible()) {
    await moreOptions.click();
    await page.getByRole('menuitem', { name: label }).click();
  } else {
    await page.getByRole('button', { name: label }).first().click();
  }
}

test.describe('Artist interview', () => {
  test('tab is hidden when chat is off and appears when chat list is available', async ({
    authenticatedPage: page,
  }) => {
    await wireInterviewApi(page, { chatListStatus: 404 });
    await page.goto(`/app/artists/${artist.id}`);
    await expect(page.getByRole('heading', { name: artist.name })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Interview' })).toHaveCount(0);

    await page.unroute('**/v1/studio/**');
    await wireInterviewApi(page);
    await page.goto(`/app/artists/${artist.id}`);
    await expect(page.getByRole('link', { name: 'Interview' })).toBeVisible();
  });

  test('first send creates a chat, shows typing, then recovers the complete reply by watchdog @cross-browser', async ({
    authenticatedPage: page,
  }) => {
    await page.clock.install();
    await wireInterviewApi(page);
    await page.goto(`/app/artists/${artist.id}/interview/new`);
    await page
      .getByRole('textbox', { name: 'Ask your artist something…' })
      .fill('Why did you leave?');
    await page.getByRole('button', { name: 'Send question' }).click();
    await expect(page).toHaveURL(/\/interview\/chat-interview-1$/u);
    await expect(page.getByRole('log').getByText('Why did you leave?')).toBeVisible();
    await expect(page.getByLabel('Writing a reply…')).toBeVisible();
    const replyRead = page.waitForResponse('**/v1/studio/chat-messages/artist-message');
    await page.clock.runFor(15_000);
    expect((await replyRead).ok()).toBe(true);
    await expect(page.getByText('I remember the small room and the rain.')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Why did you leave?' })).toBeVisible();
  });

  test('a failed reply shows its explanation, refund, and Ask again refills the composer', async ({
    authenticatedPage: page,
  }) => {
    await wireInterviewApi(page, { failReply: true });
    await page.goto(`/app/artists/${artist.id}/interview/new`);
    await page
      .getByRole('textbox', { name: 'Ask your artist something…' })
      .fill('Tell me about the song');
    await page.getByRole('button', { name: 'Send question' }).click();
    await expect(page.getByText(/content rules/)).toBeVisible();
    await expect(page.getByText('Refunded', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Ask again' }).click();
    await expect(page.getByRole('textbox', { name: 'Ask your artist something…' })).toHaveValue(
      'Tell me about the song',
    );
  });

  test('Show earlier messages loads the older page', async ({ authenticatedPage: page }) => {
    const chat = makeChat({
      id: 'chat-history',
      artist_id: artist.id,
      title: 'Old stories',
      message_count: 10,
    });
    const older = [
      makeMessage(chat.id, { id: 'oldest', position: 1, content: 'The first story' }),
      makeMessage(chat.id, {
        id: 'oldest-reply',
        position: 2,
        role: 'artist',
        status: 'complete',
        content: 'The first reply',
      }),
    ];
    const newer = Array.from({ length: 4 }, (_, index) => {
      const position = 3 + index * 2;
      return [
        makeMessage(chat.id, {
          id: `recent-question-${index}`,
          position,
          content: `Recent question ${index + 1}. ${'The memory keeps returning. '.repeat(8)}`,
        }),
        makeMessage(chat.id, {
          id: `recent-reply-${index}`,
          position: position + 1,
          role: 'artist',
          status: 'complete',
          content: `Recent reply ${index + 1}. ${'I remember the room in detail. '.repeat(8)}`,
        }),
      ];
    }).flat();
    const state = await wireInterviewApi(page, { messagePages: [newer, older] });
    state.chats.set(chat.id, chat);
    state.messages.set(chat.id, [...older, ...newer]);
    await page.goto(`/app/artists/${artist.id}/interview/${chat.id}`);
    const showEarlier = page.getByRole('button', { name: 'Show earlier messages' });
    await expect(showEarlier).toBeVisible();
    await showEarlier.scrollIntoViewIfNeeded();
    const firstMessage = page
      .getByRole('log')
      .locator('article')
      .filter({ hasText: 'Recent question 1.' })
      .first();
    const firstMessageY = (await firstMessage.boundingBox())?.y;
    expect(firstMessageY).toBeDefined();
    await showEarlier.click();
    await expect(page.getByText('The first story')).toBeVisible();
    await expect
      .poll(async () => {
        const y = (await firstMessage.boundingBox())?.y;
        return y === undefined || firstMessageY === undefined
          ? Number.POSITIVE_INFINITY
          : Math.abs(y - firstMessageY);
      })
      .toBeLessThanOrEqual(4);
  });

  test('rename and delete handle chat_busy, then return to the list', async ({
    authenticatedPage: page,
  }) => {
    const chat = makeChat({ id: 'chat-actions', artist_id: artist.id, title: 'Before rename' });
    const state = await wireInterviewApi(page);
    state.chats.set(chat.id, chat);
    state.setDeleteBusyOnce();
    await page.goto(`/app/artists/${artist.id}/interview/${chat.id}`);
    await openChatAction(page, 'Rename');
    await page.getByLabel('Title').fill('After rename');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { name: 'After rename' })).toBeVisible();
    await openChatAction(page, 'Delete');
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect(dialog.getByRole('alert')).toContainText('finishing a reply');
    await dialog.getByRole('button', { name: 'Delete' }).click();
    await expect(page).toHaveURL(new RegExp(`/app/artists/${artist.id}/interview$`, 'u'));
  });

  test('402 keeps the question and shows a top-up action', async ({ authenticatedPage: page }) => {
    const state = await wireInterviewApi(page);
    state.setSendStatus(402);
    await page.goto(`/app/artists/${artist.id}/interview/new`);
    const input = page.getByRole('textbox', { name: 'Ask your artist something…' });
    await input.fill('Keep this question');
    await page.getByRole('button', { name: 'Send question' }).click();
    await expect(page.getByText('Not enough tokens.')).toBeVisible();
    await expect(input).toHaveValue('Keep this question');
    await expect(page.getByRole('link', { name: 'Go to billing' })).toBeVisible();
  });

  test('@cross-browser saves an artist reply as a memory', async ({ authenticatedPage: page }) => {
    const chat = makeChat({
      id: 'chat-memory-bridge',
      artist_id: artist.id,
      title: 'The rainy room',
      message_count: 2,
    });
    const state = await wireInterviewApi(page);
    const reply = makeMessage(chat.id, {
      id: 'reply-memory-bridge',
      position: 2,
      role: 'artist',
      status: 'complete',
      content: 'I remember the small room and the rain.',
    });
    state.chats.set(chat.id, chat);
    state.messages.set(chat.id, [makeMessage(chat.id, { id: 'question-memory-bridge' }), reply]);
    await page.goto(`/app/artists/${artist.id}/interview/${chat.id}`);
    await page.getByRole('button', { name: 'Message actions' }).last().click();
    const saveAction = page.getByRole('menuitem', { name: 'Save as memory' });
    await expect(saveAction).toContainText(
      'Drafted by AI. Uses your tokens; refunded if it fails.',
    );
    await saveAction.click();
    await expect(page.getByRole('heading', { name: 'Save as memory' })).toBeVisible();
    await expect(page.getByLabel('What happened?')).toHaveValue(reply.content);
    await expectNoSeriousAxeViolations(page);
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Message actions' }).last().click();
    await page.getByRole('menuitem', { name: 'Write it myself' }).click();
    await expect(
      page.getByRole('dialog', { name: 'Save as memory' }).getByText('Write it myself'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Message actions' }).last().click();
    await page.getByRole('menuitem', { name: 'Save as memory' }).click();
    await expect(page.getByLabel('What happened?')).toHaveValue(reply.content);
    await page.getByText('More', { exact: true }).click();
    await page.getByLabel('Title').fill('My edited memory');
    await page.getByRole('button', { name: 'Save memory' }).click();
    await expect.poll(() => state.memoryCreates.length).toBe(1);
    expect(state.draftRequests).toHaveLength(1);
    expect(state.memoryCreates[0]).toMatchObject({
      title: 'My edited memory',
      from_draft_id: 'memory-draft-1',
    });
    await expect(page.getByRole('link', { name: 'Open diary' })).toBeVisible();
  });

  test('@cross-browser closes the sheet during a save and reopens to the saved state', async ({
    authenticatedPage: page,
  }) => {
    const chat = makeChat({
      id: 'chat-late-memory-save',
      artist_id: artist.id,
      title: 'A memory that takes a moment',
      message_count: 2,
    });
    const state = await wireInterviewApi(page, { memoryCreateDelayMs: 2_000 });
    const reply = makeMessage(chat.id, {
      id: 'reply-late-memory-save',
      position: 2,
      role: 'artist',
      status: 'complete',
      content: 'The light stayed on after the rain.',
    });
    state.chats.set(chat.id, chat);
    state.messages.set(chat.id, [makeMessage(chat.id, { id: 'question-late-memory-save' }), reply]);
    await page.goto(`/app/artists/${artist.id}/interview/${chat.id}`);
    await page.getByRole('button', { name: 'Message actions' }).last().click();
    await page.getByRole('menuitem', { name: 'Save as memory' }).click();
    await expect(page.getByLabel('What happened?')).toHaveValue(reply.content);
    await page.getByText('More', { exact: true }).click();
    await page.getByLabel('Title').fill('A saved late memory');
    await page.getByRole('button', { name: 'Save memory' }).click();
    await expect.poll(() => state.memoryCreates.length).toBe(1);
    await page.getByRole('button', { name: 'Close' }).click();
    await page.getByRole('button', { name: 'Message actions' }).last().click();
    await page.getByRole('menuitem', { name: 'Save as memory' }).click();
    await expect(page.getByLabel('What happened?')).toHaveValue(reply.content);
    await expect(
      page.getByRole('dialog', { name: 'Save as memory' }).getByText('Memory saved'),
    ).toBeVisible();
    expect(state.memoryCreates).toHaveLength(1);
  });

  test('writes a memory myself from my own message without a draft request', async ({
    authenticatedPage: page,
  }) => {
    const chat = makeChat({
      id: 'chat-manual-memory',
      artist_id: artist.id,
      title: 'My note',
      message_count: 1,
    });
    const state = await wireInterviewApi(page);
    const question = makeMessage(chat.id, {
      id: 'question-manual-memory',
      content: 'I wrote this down myself.',
    });
    state.chats.set(chat.id, chat);
    state.messages.set(chat.id, [question]);
    await page.goto(`/app/artists/${artist.id}/interview/${chat.id}`);
    await page.getByRole('button', { name: 'Message actions' }).click();
    await page.getByRole('menuitem', { name: 'Write it myself' }).click();
    await expect(page.getByLabel('What happened?')).toHaveValue(question.content);
    await page.getByRole('button', { name: 'Save memory' }).click();
    await expect.poll(() => state.memoryCreates.length).toBe(1);
    expect(state.draftRequests).toHaveLength(0);
    expect(state.memoryCreates[0]).not.toHaveProperty('from_draft_id');
  });

  test('@cross-browser uses a reply as a track idea', async ({ authenticatedPage: page }) => {
    const chat = makeChat({
      id: 'chat-track-bridge',
      artist_id: artist.id,
      title: 'A track idea',
      message_count: 2,
    });
    const state = await wireInterviewApi(page);
    const excerpt = 'I remember the small room and the rain.';
    state.chats.set(chat.id, chat);
    state.messages.set(chat.id, [
      makeMessage(chat.id, { id: 'question-track-bridge', content: 'What stayed with you?' }),
      makeMessage(chat.id, {
        id: 'reply-track-bridge',
        position: 2,
        role: 'artist',
        status: 'complete',
        content: excerpt,
      }),
    ]);
    await page.goto(`/app/artists/${artist.id}/interview/${chat.id}`);
    await page.getByRole('button', { name: 'Message actions' }).last().click();
    await page.getByRole('menuitem', { name: 'Use as track idea' }).click();
    await expect(page.getByRole('heading', { name: 'Use as track idea' })).toBeVisible();
    await expectNoSeriousAxeViolations(page);
    await page.getByRole('button', { name: /Mira’s songs/u }).click();
    await page.getByRole('button', { name: 'Rain Song' }).click();
    await expect(page).toHaveURL(/\/app\/studio\/idea-project\/tracks\/idea-track$/u);
    await expect(page.locator('#run-plan-brief')).toHaveValue(excerpt);
    await expect(page).not.toHaveURL(/compose=plan/u);
  });

  test('@cross-browser announces a draft that finishes after the sheet closes', async ({
    authenticatedPage: page,
  }) => {
    const chat = makeChat({
      id: 'chat-background-draft',
      artist_id: artist.id,
      title: 'A story to remember',
      message_count: 1,
    });
    const state = await wireInterviewApi(page, { pendingMemoryDraft: true });
    const source = makeMessage(chat.id, {
      id: 'message-background-draft',
      content: 'The room smelled like rain.',
    });
    state.chats.set(chat.id, chat);
    state.messages.set(chat.id, [source]);

    await page.unroute('**/v1/events/sse-ticket');
    await page.route('**/v1/events/sse-ticket', (route) =>
      jsonRoute({ ticket: 'memory-draft-ticket' })(route),
    );
    let releaseEvent!: () => void;
    const eventGate = new Promise<void>((resolve) => (releaseEvent = resolve));
    let signalStream!: () => void;
    const streamStarted = new Promise<void>((resolve) => (signalStream = resolve));
    await page.route('**/v1/events/stream**', async (route) => {
      signalStream();
      await eventGate;
      const completed = state.completeDraft('memory-draft-1');
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: `event: studio.memory_draft.updated\ndata: ${JSON.stringify({
          draft_id: completed.id,
          chat_id: completed.chat_id,
          source_message_id: completed.source_message_id,
          status: completed.status,
          revision: completed.revision,
        })}\n\n`,
      });
    });

    await page.goto(`/app/artists/${artist.id}/interview/${chat.id}`);
    await streamStarted;
    await page.getByRole('button', { name: 'Message actions' }).click();
    await page.getByRole('menuitem', { name: 'Save as memory' }).click();
    await expect(
      page.getByText("You can close this. You'll be told when the draft is ready."),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();
    releaseEvent();
    await expect(page.getByText('Memory draft ready for Mira Vale')).toBeVisible();

    await page.getByRole('button', { name: /Activity, 1 unread/u }).click();
    const activity = page.getByRole('dialog', { name: 'Activity' });
    const readyEntry = activity.getByRole('link', { name: /Memory draft ready for Mira Vale/u });
    await expect(readyEntry).toBeVisible();
    await readyEntry.click();
    await expect(page).toHaveURL(new RegExp(`/interview/${chat.id}$`, 'u'));
    await expect(page.getByRole('heading', { name: 'Save as memory' })).toBeVisible();
    await expect(page.getByLabel('What happened?')).toHaveValue(source.content);
  });

  test('passes axe on the interview tab and conversation', async ({ authenticatedPage: page }) => {
    const chat = makeChat({
      id: 'chat-axe',
      artist_id: artist.id,
      title: 'Axe interview',
      message_count: 2,
    });
    const state = await wireInterviewApi(page);
    state.chats.set(chat.id, chat);
    state.messages.set(chat.id, [
      makeMessage(chat.id),
      makeMessage(chat.id, {
        id: 'artist-axe',
        position: 2,
        role: 'artist',
        status: 'complete',
        content: 'A clear answer.',
      }),
    ]);
    await page.goto(`/app/artists/${artist.id}/interview`);
    await expect(page.getByRole('heading', { level: 2, name: 'Interview' })).toBeVisible();
    await expectNoSeriousAxeViolations(page);
    await page.goto(`/app/artists/${artist.id}/interview/${chat.id}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Axe interview' })).toBeVisible();
    await expectNoSeriousAxeViolations(page);
  });
});
