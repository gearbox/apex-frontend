import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, type InfiniteData } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { MOCK_BASE_URL } from '../../mocks/config';
import {
  makeSunoAccount,
  makeSunoConnection,
  makeSunoGeneration,
  makeSunoImportOut,
} from '../../mocks/factories/studio';
import {
  resetSunoMockStore,
  setSunoAccountMissing,
  setSunoMockState,
} from '../../mocks/handlers/integrations';
import type { SunoGenerationUpdatedPayload } from '$lib/api/events';
import {
  dismissSunoSongMutationOptions,
  isActiveGeneration,
  keepSunoSongMutationOptions,
  sunoAccountQueryOptions,
  sunoGenerationState,
  sunoGenerationQueryOptions,
  sunoGenerationsInfiniteQueryOptions,
  sunoGenerationMutationKey,
  submitSunoGenerationMutationOptions,
  upsertGenerationFromEvent,
  upsertGenerationFromRest,
  clearSunoGenerationRevisions,
  retrySunoStatus,
  sunoStatusError,
} from './sunoGeneration';
import { studioKeys, studioScopes } from './studio';
import type { GenerationPage, SunoGeneration } from './sunoGeneration';
import { studioMutationKeys } from './studioTracks';

function page(items: SunoGeneration[], next: string | null = null): GenerationPage {
  return { items, limit: 20, has_more: next !== null, next_cursor: next };
}

afterEach(() => {
  clearSunoGenerationRevisions();
  resetSunoMockStore();
});

describe('Suno generation queries', () => {
  it.each([
    ['connection failed', true, false, 'connection-error', null, 1, 0],
    ['account failed', false, true, null, 'account-error', 0, 1],
    ['both failed', true, true, 'connection-error', 'account-error', 1, 1],
    ['neither failed', false, false, null, null, 0, 0],
  ] as const)(
    'reports and retries status failures when %s',
    async (
      _label,
      connectionFailed,
      accountFailed,
      connectionError,
      accountError,
      connectionCalls,
      accountCalls,
    ) => {
      const connectionRefetch = vi.fn().mockResolvedValue(undefined);
      const accountRefetch = vi.fn().mockResolvedValue(undefined);
      const connection = {
        isError: connectionFailed,
        error: connectionError,
        refetch: connectionRefetch,
      };
      const account = { isError: accountFailed, error: accountError, refetch: accountRefetch };
      expect(sunoStatusError(connection, account)).toBe(
        connectionFailed ? connectionError : accountFailed ? accountError : null,
      );
      await retrySunoStatus(connection, account);
      expect(connectionRefetch).toHaveBeenCalledTimes(connectionCalls);
      expect(accountRefetch).toHaveBeenCalledTimes(accountCalls);
    },
  );

  it('account 404 is generation off, and derives connection and plan gates', () => {
    const account = { error: null, isPending: false };
    expect(
      sunoGenerationState('active', makeSunoConnection({ connected: true }), {
        ...account,
        data: null,
      }),
    ).toBe('off');
    expect(sunoGenerationState('loading', null, { ...account, data: makeSunoAccount() })).toBe(
      'loading',
    );
    expect(sunoGenerationState('error', null, { ...account, data: null })).toBe('error');
    expect(
      sunoGenerationState('not_connected', null, { ...account, data: makeSunoAccount() }),
    ).toBe('not_connected');
    expect(
      sunoGenerationState('active', makeSunoConnection({ connected: true, can_generate: false }), {
        ...account,
        data: makeSunoAccount(),
      }),
    ).toBe('not_allowed');
    expect(
      sunoGenerationState('active', makeSunoConnection({ connected: true, can_generate: true }), {
        ...account,
        data: makeSunoAccount({
          can: { generate_custom: false, advanced_controls: true, voices: true, download: true },
        }),
      }),
    ).toBe('plan_not_allowed');
    expect(
      sunoGenerationState('active', makeSunoConnection({ connected: true, can_generate: true }), {
        ...account,
        data: makeSunoAccount({
          can: { generate_custom: true, advanced_controls: true, voices: true, download: true },
        }),
      }),
    ).toBe('ready');
    expect(sunoAccountQueryOptions(false).enabled).toBe(false);
  });

  it('maps the account route 404 hook to null', async () => {
    setSunoMockState(makeSunoConnection({ connected: true, status: 'active' }), true);
    setSunoAccountMissing();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    expect(await qc.fetchQuery(sunoAccountQueryOptions())).toBeNull();
    qc.clear();
  });

  it('active detection and list polling follow the cached generation status', () => {
    const active = makeSunoGeneration({ status: 'submitted' });
    const done = makeSunoGeneration({ status: 'succeeded' });
    expect(isActiveGeneration(active)).toBe(true);
    expect(isActiveGeneration(done)).toBe(false);
    const refetchInterval = sunoGenerationsInfiniteQueryOptions('track')
      .refetchInterval as (query: {
      state: { data?: InfiniteData<GenerationPage> };
    }) => number | false;
    expect(
      refetchInterval({ state: { data: { pages: [page([active])], pageParams: [null] } } }),
    ).toBe(15_000);
    expect(
      refetchInterval({ state: { data: { pages: [page([done])], pageParams: [null] } } }),
    ).toBe(false);
  });

  it('generation queries keep in-flight generations for 30 minutes', () => {
    const qc = new QueryClient();
    expect(sunoGenerationQueryOptions(qc, 'generation').gcTime).toBe(30 * 60_000);
    expect(sunoGenerationsInfiniteQueryOptions('track').gcTime).toBe(30 * 60_000);
    qc.clear();
  });

  it('fetches a generation detail and merges REST terminal transitions', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const previous = makeSunoGeneration({
      id: 'gen-rest',
      track_id: 'track-rest',
      status: 'submitted',
    });
    const incoming = { ...previous, status: 'succeeded' as const };
    const finish = vi.fn();
    const { onSunoGenerationFinished } = await import('$lib/studio/sunoGenerationTransitions');
    const unsubscribe = onSunoGenerationFinished(finish);
    qc.setQueryData(studioKeys.sunoGeneration(previous.id), previous);
    expect(upsertGenerationFromRest(qc, incoming)).toEqual(incoming);
    expect(finish).toHaveBeenCalledTimes(1);
    expect(qc.getQueryData(studioKeys.sunoGeneration(previous.id))).toEqual(incoming);
    unsubscribe();
    qc.clear();
  });

  it('fetches the generation detail through its query option', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const result = makeSunoGeneration({ id: 'detail-gen', track_id: 'detail-track' });
    server.use(
      http.get(`${MOCK_BASE_URL}/v1/studio/suno-generations/detail-gen`, () =>
        HttpResponse.json(result),
      ),
    );
    expect(await qc.fetchQuery(sunoGenerationQueryOptions(qc, result.id))).toEqual(result);
    expect(qc.getQueryData(studioKeys.sunoGeneration(result.id))).toEqual(result);
    qc.clear();
  });

  it('submit merges and replaces on page one while leaving later pages intact', () => {
    const qc = new QueryClient();
    const first = makeSunoGeneration({ id: 'first' });
    const second = makeSunoGeneration({ id: 'second' });
    const old: InfiniteData<GenerationPage> = {
      pages: [page([first], 'page-2'), page([second])],
      pageParams: [null, 'page-2'],
    };
    qc.setQueryData(studioKeys.sunoGenerations('track'), old);
    const result = makeSunoGeneration({ id: 'new', status: 'queued', songs: [] });
    const options = submitSunoGenerationMutationOptions(qc, 'track');
    options.onSuccess?.({ status: 202, generation: result });
    const updated = qc.getQueryData<InfiniteData<GenerationPage>>(
      studioKeys.sunoGenerations('track'),
    )!;
    expect(updated.pages).toHaveLength(2);
    expect(updated.pages[0]?.items.map((item) => item.id)).toEqual(['new', 'first']);
    expect(updated.pages[1]).toEqual(old.pages[1]);
    options.onSuccess?.({ status: 200, generation: { ...result, status: 'submitted' } });
    expect(
      qc.getQueryData<InfiniteData<GenerationPage>>(studioKeys.sunoGenerations('track'))?.pages[0]
        ?.items[0]?.status,
    ).toBe('submitted');
    expect(options.scope?.id).toBe(studioScopes.track('track'));
    expect(options.mutationKey).toEqual(sunoGenerationMutationKey('track'));
    qc.clear();
  });

  it('rejects stale revisions, patches known rows and invalidates unknown generations', () => {
    const qc = new QueryClient();
    const generation = makeSunoGeneration({
      id: 'gen',
      track_id: 'track',
      status: 'submitted',
      songs: [{ ...makeSunoGeneration().songs[0]!, id: 'song', status: 'streaming' }],
    });
    qc.setQueryData(studioKeys.sunoGeneration('gen'), generation);
    qc.setQueryData(studioKeys.sunoGenerations('track'), {
      pages: [page([generation])],
      pageParams: [null],
    });
    const payload: SunoGenerationUpdatedPayload = {
      generation_id: 'gen',
      track_id: 'track',
      status: 'succeeded',
      revision: 1,
      error_code: null,
      songs: [{ id: 'song', status: 'complete' }],
    };
    expect(upsertGenerationFromEvent(qc, payload)).toBe('applied');
    expect(qc.getQueryData<SunoGeneration>(studioKeys.sunoGeneration('gen'))).toMatchObject({
      status: 'succeeded',
      songs: [{ status: 'complete' }],
    });
    expect(upsertGenerationFromEvent(qc, { ...payload, status: 'failed', revision: 1 })).toBe(
      'stale',
    );
    expect(qc.getQueryData<SunoGeneration>(studioKeys.sunoGeneration('gen'))?.status).toBe(
      'succeeded',
    );
    const unknownKey = studioKeys.sunoGenerations('track-unknown');
    qc.setQueryData(unknownKey, { pages: [page([])], pageParams: [null] });
    const result = upsertGenerationFromEvent(qc, {
      ...payload,
      generation_id: 'unknown',
      track_id: 'track-unknown',
      revision: 2,
    });
    expect(result).toBe('unknown');
    expect(qc.getQueryState(unknownKey)?.isInvalidated).toBe(true);
    qc.clear();
  });

  it('a terminal frame announces its own songs when the cache had none', async () => {
    const qc = new QueryClient();
    const queued = makeSunoGeneration({
      id: 'gen-frame-empty',
      track_id: 'track-frame-empty',
      status: 'queued',
      songs: [],
    });
    qc.setQueryData(studioKeys.sunoGeneration(queued.id), queued);
    const finish = vi.fn();
    const { onSunoGenerationFinished } = await import('$lib/studio/sunoGenerationTransitions');
    const unsubscribe = onSunoGenerationFinished(finish);
    const payload: SunoGenerationUpdatedPayload = {
      generation_id: queued.id,
      track_id: queued.track_id,
      status: 'succeeded',
      revision: 1,
      error_code: null,
      songs: [
        { id: 'frame-song-1', status: 'complete' },
        { id: 'frame-song-2', status: 'complete' },
      ],
    };
    try {
      expect(upsertGenerationFromEvent(qc, payload)).toBe('applied');
      expect(finish).toHaveBeenCalledWith(
        expect.objectContaining({
          id: queued.id,
          status: 'succeeded',
          songs: payload.songs,
        }),
      );
    } finally {
      unsubscribe();
      qc.clear();
    }
  });

  it('a terminal frame for an uncached generation is still announced', async () => {
    const qc = new QueryClient();
    const finish = vi.fn();
    const { onSunoGenerationFinished } = await import('$lib/studio/sunoGenerationTransitions');
    const unsubscribe = onSunoGenerationFinished(finish);
    const payload: SunoGenerationUpdatedPayload = {
      generation_id: 'gen-uncached-terminal',
      track_id: 'track-uncached-terminal',
      status: 'succeeded',
      revision: 1,
      error_code: null,
      songs: [{ id: 'frame-song', status: 'complete' }],
    };
    try {
      expect(upsertGenerationFromEvent(qc, payload)).toBe('unknown');
      expect(finish).toHaveBeenCalledTimes(1);
      expect(finish).toHaveBeenCalledWith({
        id: payload.generation_id,
        track_id: payload.track_id,
        status: payload.status,
        error_code: payload.error_code,
        detail: null,
        songs: payload.songs,
      });
    } finally {
      unsubscribe();
      qc.clear();
    }
  });

  it('a non-terminal frame for an uncached generation announces nothing', async () => {
    const qc = new QueryClient();
    const finish = vi.fn();
    const { onSunoGenerationFinished } = await import('$lib/studio/sunoGenerationTransitions');
    const unsubscribe = onSunoGenerationFinished(finish);
    const payload: SunoGenerationUpdatedPayload = {
      generation_id: 'gen-uncached-active',
      track_id: 'track-uncached-active',
      status: 'submitted',
      revision: 1,
      error_code: null,
      songs: [{ id: 'frame-song', status: 'streaming' }],
    };
    try {
      expect(upsertGenerationFromEvent(qc, payload)).toBe('unknown');
      expect(finish).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
      qc.clear();
    }
  });

  it('keep uses the shared audio mutation key and never reconciles documents', () => {
    const qc = new QueryClient();
    const invalidate = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    const options = keepSunoSongMutationOptions(qc, 'project', 'track');
    expect(options.mutationKey).toEqual(studioMutationKeys.trackAudio('track'));
    expect(options.scope?.id).toBe(studioScopes.track('track'));
    options.onSuccess?.(
      { status: 201, result: makeSunoImportOut() },
      { songId: 'song', body: { timing: true } },
    );
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).not.toContainEqual(
      studioKeys.versions('track', 'plan'),
    );
    qc.clear();
  });

  it('dismiss removes a song and removes an emptied finished generation', () => {
    const qc = new QueryClient();
    const generation = makeSunoGeneration({
      id: 'finished',
      track_id: 'track',
      songs: [makeSunoGeneration().songs[0]!],
    });
    qc.setQueryData(studioKeys.sunoGenerations('track'), {
      pages: [page([generation])],
      pageParams: [null],
    });
    qc.setQueryData(studioKeys.sunoGeneration('finished'), generation);
    const options = dismissSunoSongMutationOptions(qc, 'track');
    options.onSuccess?.(undefined, generation.songs[0]!.id);
    expect(
      qc.getQueryData<InfiniteData<GenerationPage>>(studioKeys.sunoGenerations('track'))?.pages[0]
        ?.items,
    ).toEqual([]);
    expect(qc.getQueryData(studioKeys.sunoGeneration('finished'))).toBeUndefined();
    qc.clear();
  });
});
