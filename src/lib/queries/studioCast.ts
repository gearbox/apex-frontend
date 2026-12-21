import type { QueryClient } from '@tanstack/svelte-query';
import apiClient from '$lib/api/client';
import { ApiRequestError, parseApiError } from '$lib/api/errors';
import type { components } from '$lib/api/types';
import { invalidateLibraryAssetMetadata } from '$lib/queries/library';
import { isCastMemberNotFound } from '$lib/studio/castErrors';
import { studioKeys, studioScopes } from './studio';
import { studioMutationKeys } from './studioTracks';

type CastMember = components['schemas']['CastMemberOut'];
type CastReference = components['schemas']['CastReferenceOut'];
type CastMemberCreate = components['schemas']['CastMemberCreate'];
type CastMemberPatch = components['schemas']['CastMemberPatch'];
type CastReferencePatch = components['schemas']['CastReferencePatch'];
type CastPage = components['schemas']['CursorPage_src.api.schemas.studio.CastMemberSummary_'];
type ReferenceMove = 'cover' | 'earlier' | 'later';

function orderedReferences(member: CastMember): CastReference[] {
  return [...member.references].sort((a, b) => a.position - b.position);
}

function applyReferenceAdded(member: CastMember, reference: CastReference): CastMember {
  const byId = new Map(member.references.map((item) => [item.id, item]));
  byId.set(reference.id, reference);
  return { ...member, references: [...byId.values()].sort((a, b) => a.position - b.position) };
}

function applyReferenceChanged(member: CastMember, reference: CastReference): CastMember {
  return {
    ...member,
    references: orderedReferences(member).map((item) =>
      item.id === reference.id ? reference : item,
    ),
  };
}

export function applyReferenceRemoved(member: CastMember, referenceId: string): CastMember {
  const references = orderedReferences(member)
    .filter((item) => item.id !== referenceId)
    .map((item, position) => ({ ...item, position }));
  return {
    ...member,
    references,
    looks: member.looks.map((look) => ({
      ...look,
      reference_ids: look.reference_ids.filter((id) => id !== referenceId),
    })),
  };
}

export function reorderedIds(
  member: CastMember,
  referenceId: string,
  move: ReferenceMove,
): string[] | null {
  const ids = orderedReferences(member).map((item) => item.id);
  const index = ids.indexOf(referenceId);
  if (index < 0) return null;
  const destination = move === 'cover' ? 0 : move === 'earlier' ? index - 1 : index + 1;
  if (destination < 0 || destination >= ids.length || destination === index) return null;
  const [id] = ids.splice(index, 1);
  if (!id) return null;
  ids.splice(destination, 0, id);
  return ids;
}

function mergeMember(qc: QueryClient, id: string, member: CastMember): void {
  qc.setQueryData<CastMember>(studioKeys.castMember(id), (current) =>
    current ? { ...current, ...member } : member,
  );
}

/** Library holds change per write; member/list caches refresh once the member's queue drains. */
export function reconcileCastMember(
  qc: QueryClient,
  id: string,
  { library }: { library: boolean },
): void {
  if (library) invalidateLibraryAssetMetadata(qc);
  const mutationKey = studioMutationKeys.castMember(id);
  if (qc.isMutating({ mutationKey }) > 1) return;
  if (qc.getQueryData<CastMember>(studioKeys.castMember(id)) !== undefined) {
    void qc.invalidateQueries({ queryKey: studioKeys.castMember(id), exact: true });
  }
  void qc.invalidateQueries({ queryKey: studioKeys.cast() });
}

export function castListInfiniteQueryOptions() {
  return {
    queryKey: studioKeys.cast(),
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }: { pageParam: string | null }) => {
      const { data, error, response } = await apiClient.GET('/v1/studio/cast', {
        params: { query: { limit: 30, ...(pageParam ? { cursor: pageParam } : {}) } },
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    getNextPageParam: (page: CastPage) => page.next_cursor ?? undefined,
  };
}

export function castMemberQueryOptions(id: string) {
  return {
    queryKey: studioKeys.castMember(id),
    queryFn: async () => {
      const { data, error, response } = await apiClient.GET('/v1/studio/cast/{member_id}', {
        params: { path: { member_id: id } },
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    retry: (failureCount: number, error: unknown) =>
      !isCastMemberNotFound(error) && failureCount < 1,
  };
}

export function createCastMemberMutationOptions(qc: QueryClient) {
  return {
    mutationKey: studioMutationKeys.castList(),
    scope: { id: studioScopes.castList() },
    mutationFn: async (body: CastMemberCreate) => {
      const { data, error, response } = await apiClient.POST('/v1/studio/cast', { body });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    onSuccess: (member: CastMember) => {
      qc.setQueryData(studioKeys.castMember(member.id), member);
      void qc.invalidateQueries({ queryKey: studioKeys.cast() });
    },
  };
}

export function patchCastMemberMutationOptions(qc: QueryClient, id: string) {
  const mutationKey = studioMutationKeys.castMember(id);
  return {
    mutationKey,
    scope: { id: studioScopes.castMember(id) },
    mutationFn: async (patch: CastMemberPatch) => {
      const { data, error, response } = await apiClient.PATCH('/v1/studio/cast/{member_id}', {
        params: { path: { member_id: id } },
        body: patch,
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    onSuccess: (member: CastMember) => mergeMember(qc, id, member),
    onSettled: () => reconcileCastMember(qc, id, { library: false }),
  };
}

export function deleteCastMemberMutationOptions(qc: QueryClient, id: string) {
  return {
    mutationKey: studioMutationKeys.castMember(id),
    scope: { id: studioScopes.castMember(id) },
    mutationFn: async () => {
      const { error, response } = await apiClient.DELETE('/v1/studio/cast/{member_id}', {
        params: { path: { member_id: id } },
      });
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
    },
    onSuccess: () => qc.removeQueries({ queryKey: studioKeys.castMember(id), exact: true }),
    onSettled: (_data: void | undefined, error: unknown) =>
      reconcileCastMember(qc, id, { library: error == null }),
  };
}

export function addCastReferenceMutationOptions(qc: QueryClient, id: string) {
  return {
    mutationKey: studioMutationKeys.castMember(id),
    scope: { id: studioScopes.castMember(id) },
    mutationFn: async (body: components['schemas']['CastReferenceIn']) => {
      const { data, error, response } = await apiClient.POST(
        '/v1/studio/cast/{member_id}/references',
        { params: { path: { member_id: id } }, body },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    onSuccess: (reference: CastReference) => {
      qc.setQueryData<CastMember>(studioKeys.castMember(id), (member) =>
        member ? applyReferenceAdded(member, reference) : member,
      );
    },
    onSettled: (_data: CastReference | undefined, error: unknown) =>
      reconcileCastMember(qc, id, { library: error == null }),
  };
}

export function patchCastReferenceMutationOptions(qc: QueryClient, id: string) {
  return {
    mutationKey: studioMutationKeys.castMember(id),
    scope: { id: studioScopes.castMember(id) },
    mutationFn: async ({
      referenceId,
      patch,
    }: {
      referenceId: string;
      patch: CastReferencePatch;
    }) => {
      const { data, error, response } = await apiClient.PATCH(
        '/v1/studio/cast/{member_id}/references/{reference_id}',
        { params: { path: { member_id: id, reference_id: referenceId } }, body: patch },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    onSuccess: (reference: CastReference) => {
      qc.setQueryData<CastMember>(studioKeys.castMember(id), (member) =>
        member ? applyReferenceChanged(member, reference) : member,
      );
    },
    onSettled: (
      _data: CastReference | undefined,
      error: unknown,
      variables: { referenceId: string; patch: CastReferencePatch },
    ) =>
      reconcileCastMember(qc, id, {
        library: error == null && variables.patch.asset !== undefined,
      }),
  };
}

export function deleteCastReferenceMutationOptions(qc: QueryClient, id: string) {
  return {
    mutationKey: studioMutationKeys.castMember(id),
    scope: { id: studioScopes.castMember(id) },
    mutationFn: async (referenceId: string) => {
      const { error, response } = await apiClient.DELETE(
        '/v1/studio/cast/{member_id}/references/{reference_id}',
        { params: { path: { member_id: id, reference_id: referenceId } }, body: undefined },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return referenceId;
    },
    onSuccess: (referenceId: string) => {
      qc.setQueryData<CastMember>(studioKeys.castMember(id), (member) =>
        member ? applyReferenceRemoved(member, referenceId) : member,
      );
    },
    onSettled: (_data: string | undefined, error: unknown) =>
      reconcileCastMember(qc, id, { library: error == null }),
  };
}

export function reorderCastReferenceMutationOptions(qc: QueryClient, id: string) {
  return {
    mutationKey: studioMutationKeys.castMember(id),
    scope: { id: studioScopes.castMember(id) },
    mutationFn: async ({ referenceId, move }: { referenceId: string; move: ReferenceMove }) => {
      const cached = qc.getQueryData<CastMember>(studioKeys.castMember(id));
      const referenceIds = cached ? reorderedIds(cached, referenceId, move) : null;
      if (!referenceIds) return null;
      const { data, error, response } = await apiClient.PUT(
        '/v1/studio/cast/{member_id}/references/order',
        { params: { path: { member_id: id } }, body: { reference_ids: referenceIds } },
      );
      if (error) throw new ApiRequestError(parseApiError(error, response.status));
      return data;
    },
    onSuccess: (member: CastMember | null) => {
      if (member) mergeMember(qc, id, member);
    },
    onSettled: () => reconcileCastMember(qc, id, { library: false }),
  };
}
