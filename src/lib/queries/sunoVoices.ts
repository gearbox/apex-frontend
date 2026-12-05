import { keepPreviousData, type QueryClient } from '@tanstack/svelte-query';
import apiClient from '$lib/api/client';
import { ApiRequestError, throwApiError } from '$lib/api/errors';
import type { components } from '$lib/api/types';
import { noteSunoConnectionError, sunoKeys, type SunoConnection, type SunoState } from './sunoLink';
import type { SunoAccount } from './sunoGeneration';

export type SunoVoice = components['schemas']['SunoVoiceOut'];
export type SunoVoiceCollection = 'own' | 'loved';
type SunoVoicePage = components['schemas']['SunoVoicePageOut'];

export function isUsableSunoVoiceId(id: string): boolean {
  return /^[A-Za-z0-9-]{1,64}$/.test(id);
}

export function normalizeVoiceSearch(raw: string): string {
  const trimmed = raw.trim();
  return Array.from(trimmed).slice(0, 200).join('');
}

export function sunoVoicesInfiniteQueryOptions(
  qc: QueryClient,
  input: { collection: SunoVoiceCollection; query: string; enabled?: boolean },
) {
  const normalizedQuery = normalizeVoiceSearch(input.query);
  return {
    queryKey: sunoKeys.voicePage(input.collection, normalizedQuery),
    enabled: input.enabled ?? true,
    initialPageParam: null as string | null,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    gcTime: 10 * 60_000,
    retry: (count: number, error: unknown) =>
      !(error instanceof ApiRequestError && error.status_code >= 400 && error.status_code < 500) &&
      count < 1,
    queryFn: async ({ pageParam }: { pageParam: string | null }): Promise<SunoVoicePage> => {
      const { data, error, response } = (await apiClient.GET('/v1/integrations/suno/voices', {
        params: {
          query: {
            collection: input.collection,
            limit: 20,
            ...(pageParam ? { cursor: pageParam } : {}),
            ...(normalizedQuery ? { query: normalizedQuery } : {}),
          },
        },
      })) as { data?: SunoVoicePage; error?: unknown; response: Response };
      if (error) {
        try {
          throwApiError(error, 'Could not load Suno voices', response.status, response.headers);
        } catch (caught) {
          noteSunoConnectionError(qc, caught);
          if (pageParam && caught instanceof ApiRequestError && caught.error === 'invalid_cursor') {
            await qc.resetQueries({
              queryKey: sunoKeys.voicePage(input.collection, normalizedQuery),
              exact: true,
            });
          }
          throw caught;
        }
      }
      if (!data)
        throwApiError(error, 'Could not load Suno voices', response.status, response.headers);
      for (const voice of data.items) qc.setQueryData(sunoKeys.voice(voice.id), voice);
      return data;
    },
    getNextPageParam: (page: SunoVoicePage) => page.next_cursor ?? undefined,
  };
}

async function findVoiceById(id: string, qc: QueryClient): Promise<SunoVoice | null> {
  for (const collection of ['own', 'loved'] as const) {
    const { data, error, response } = (await apiClient.GET('/v1/integrations/suno/voices', {
      params: { query: { collection, query: id, limit: 50 } },
    })) as { data?: SunoVoicePage; error?: unknown; response: Response };
    if (error) {
      try {
        throwApiError(error, 'Could not load Suno voice', response.status, response.headers);
      } catch (caught) {
        noteSunoConnectionError(qc, caught);
        throw caught;
      }
    }
    if (!data) throwApiError(error, 'Could not load Suno voice', response.status, response.headers);
    const match = data.items.find((voice) => voice.id === id);
    if (match) return match;
  }
  return null;
}

export function sunoVoiceQueryOptions(qc: QueryClient, id: string | null, enabled = true) {
  const validId = id !== null && isUsableSunoVoiceId(id);
  return {
    queryKey: sunoKeys.voice(id ?? ''),
    enabled: enabled && validId,
    staleTime: 10 * 60_000,
    gcTime: 10 * 60_000,
    retry: (count: number, error: unknown) =>
      !(error instanceof ApiRequestError && error.status_code >= 400 && error.status_code < 500) &&
      count < 1,
    queryFn: async () => {
      if (!id || !validId) return null;
      return findVoiceById(id, qc);
    },
  };
}

export type SunoVoicesState =
  'loading' | 'off' | 'not_connected' | 'reauth' | 'not_on_plan' | 'ready' | 'error';

export function sunoVoicesState(
  link: SunoState,
  connection: SunoConnection | null | undefined,
  account: { data?: SunoAccount | null; error: unknown; isPending: boolean },
): SunoVoicesState {
  if (link === 'loading') return 'loading';
  if (link === 'off') return 'off';
  if (link === 'error') return 'error';
  if (link === 'not_connected' || connection?.connected === false) return 'not_connected';
  if (
    link === 'reauth' ||
    (account.error instanceof ApiRequestError && account.error.error === 'suno_reauth_required')
  )
    return 'reauth';
  if (account.error instanceof ApiRequestError && account.error.error === 'suno_not_connected')
    return 'not_connected';
  if (account.isPending) return 'loading';
  if (account.data === null) return 'off';
  if (account.error || account.data === undefined) return 'error';
  if (!account.data.can.voices) return 'not_on_plan';
  return 'ready';
}
