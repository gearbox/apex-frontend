import type { components } from '$lib/api/types';
import type { SessionTracker } from '$lib/utils/sessionTracker';

type CastMember = components['schemas']['CastMemberOut'];
type CastMemberCreate = components['schemas']['CastMemberCreate'];

type CreatePerformerStep = 'idle' | 'creating' | 'linking' | 'done' | 'link_failed' | 'error';

interface CreatePerformerOptions {
  artistId: string;
  session: SessionTracker;
  mutations: {
    create: (body: CastMemberCreate) => Promise<CastMember>;
    link: (artistId: string, castMemberId: string) => Promise<unknown>;
  };
  onDone?: (member: CastMember) => void;
  onLateDone?: (member: CastMember) => void;
  onError?: (error: unknown) => void;
  onLateError?: (error: unknown) => void;
}

/** Creates the cast member once, then links the artist; retries never repeat creation. */
export function createPerformerFlow(options: CreatePerformerOptions) {
  const artistId = options.artistId;
  const state = $state<{
    step: CreatePerformerStep;
    member: CastMember | null;
    error: unknown;
    retrying: boolean;
  }>({ step: 'idle', member: null, error: null, retrying: false });

  async function link(member: CastMember, session: { active: boolean }): Promise<void> {
    state.step = 'linking';
    try {
      await options.mutations.link(artistId, member.id);
      state.step = 'done';
      state.error = null;
      if (session.active) options.onDone?.(member);
      else options.onLateDone?.(member);
    } catch (error) {
      state.error = error;
      if (session.active) {
        state.step = 'link_failed';
        options.onError?.(error);
      } else {
        state.step = 'link_failed';
        options.onLateError?.(error);
      }
    } finally {
      state.retrying = false;
    }
  }

  async function submit(body: CastMemberCreate): Promise<void> {
    if (state.step === 'creating' || state.step === 'linking') return;
    const session = options.session.capture();
    const snapshot = { ...body };
    state.step = 'creating';
    state.error = null;
    state.member = null;
    state.retrying = false;
    try {
      const member = await options.mutations.create(snapshot);
      state.member = member;
      await link(member, session);
    } catch (error) {
      state.error = error;
      state.step = 'error';
      if (session.active) options.onError?.(error);
      else options.onLateError?.(error);
    }
  }

  async function retryLink(): Promise<void> {
    if (state.step !== 'link_failed' || !state.member) return;
    const session = options.session.capture();
    state.retrying = true;
    await link(state.member, session);
  }

  return {
    artistId,
    state,
    get busy() {
      return state.step === 'creating' || state.step === 'linking';
    },
    submit,
    retryLink,
  };
}
