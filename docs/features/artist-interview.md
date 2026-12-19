# Artist interviews

Scope: `src/lib/studio/chat/`, `src/lib/components/studio/chat/`, interview queries and routes.

## Interviews

Each artist can have a paged list of interviews. An interview is a conversation with that artist,
with messages paged newest first and displayed in position order. Sending a question creates a
complete user message and a pending artist reply in one idempotent request. The reply streams over
the session event stream; reconnects, sequence gaps, and quiet pending replies recover from the
message endpoint. Failed replies are terminal and refunded. The per-user composer and per-chat
stream state stay in memory and are cleared at sign-out.

The interview page supports creating, renaming, and deleting chats. A pending reply blocks another
send. Chat feature-off responses hide the interview surface while leaving the artist diary
available. Message content remains interview material until the user saves it as an artist memory.

## Message actions

Every complete user or artist message has one **Message actions** menu. Pending and failed messages
have no menu. Its actions are **Save as memory**, **Write it myself**, and **Use as track idea**. The
paid draft action shows its token and refund note before use; both other actions are free.

## Memory drafts

Save as memory creates an asynchronous, idempotent server draft from a complete message. A per-user
flow keeps its idempotency key, status, and editable form in memory, so a retry reuses the key and a
failed draft can start a new attempt. Draft content fills the existing memory form once; closing the
sheet keeps edits in the flow. Saving sends the edited fields with `from_draft_id`, which gives the
memory chat origin. If the server can no longer link the draft, the user can explicitly save the
same fields without the link. Write it myself opens that form with the original message and saves
with user origin, without a draft request. The AI draft and manual form are kept separately per
message.

The event sink fetches newer draft revisions and reconciles pending drafts on connection, when the
page becomes visible, and while the event stream is down. A pending-to-terminal transition creates
one Activity item and a toast unless that draft is open. Activity links reopen the draft from its
server id; no interview content or idempotency key is persisted locally.

## Track ideas

Use as track idea takes the selected text only when the whole selection belongs to the message;
otherwise it uses the full message. The sheet lists only the artist's projects, across up to ten
automatically loaded pages, and lets the user select an existing track or create a titled track. A
project with 64 tracks cannot create another. If there are no matching projects, the user can open
the new-project flow and return to tap the action again.

Choosing a track places the excerpt in that track's Plan brief. A different, unsent brief requires
confirmation before replacement. The client navigates to the plan sheet with `?compose=plan`, which
is removed after handling. Nothing is sent or charged until the user starts the run. Text over the
4,000-code-point brief limit remains intact and is blocked by the run form's existing validation.

## Session and cache ownership

Draft flows are keyed by user and source message, never written to local storage, removed with their
chat, and cleared with the other Studio session state on sign-out or account deletion. The server
draft cache is revision guarded. Activity storage remains at `apex:activity:v1:` and validates fields
by entry kind so older run and Suno notices remain readable.

## Tests that guard this

- `src/lib/studio/chat/chatEventSink.test.ts`
- `src/lib/studio/chat/chatMemoryDraftFlows.test.ts`
- `src/lib/studio/chat/trackIdea.test.ts`
- `src/lib/components/studio/chat/ChatMemoryDraftSheet.test.ts`
- `tests/e2e/artists/interview.spec.ts`
