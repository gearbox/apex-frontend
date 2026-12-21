import { describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../mocks/config';
import {
  addCastReferenceMutationOptions,
  applyReferenceRemoved,
  castListInfiniteQueryOptions,
  castMemberQueryOptions,
  patchCastMemberMutationOptions,
  reconcileCastMember,
  reorderedIds,
  reorderCastReferenceMutationOptions,
} from './studioCast';
import { studioKeys, studioScopes } from './studio';
import { studioMutationKeys } from './studioTracks';
import { libraryKeys } from './library';
import { makeCastLook, makeCastMember, makeCastReference } from '../../mocks/factories/studio';

describe('cast query helpers', () => {
  const refs = [
    makeCastReference({ id: 'a', position: 0 }),
    makeCastReference({ id: 'b', position: 1 }),
    makeCastReference({ id: 'c', position: 2 }),
  ];
  const member = makeCastMember({
    references: refs,
    looks: [makeCastLook({ reference_ids: ['a', 'b'] })],
  });

  it('reorders references and refuses moves that do nothing', () => {
    expect(reorderedIds(member, 'c', 'cover')).toEqual(['c', 'a', 'b']);
    expect(reorderedIds(member, 'c', 'earlier')).toEqual(['a', 'c', 'b']);
    expect(reorderedIds(member, 'a', 'earlier')).toBeNull();
  });

  it('compacts positions and removes references from cached looks', () => {
    expect(applyReferenceRemoved(member, 'b')).toMatchObject({
      references: [
        { id: 'a', position: 0 },
        { id: 'c', position: 1 },
      ],
      looks: [{ reference_ids: ['a'] }],
    });
  });

  it('uses cursor pagination and a single per-member scope/key', () => {
    expect(
      castListInfiniteQueryOptions().getNextPageParam({ next_cursor: 'cursor-2' } as never),
    ).toBe('cursor-2');
    expect(studioScopes.castMember('one')).toBe(studioScopes.castMember('one'));
    expect(studioMutationKeys.castMember('one')).toEqual([
      'studio',
      'mutation',
      'cast-member',
      'one',
    ]);
    expect(studioKeys.cast()).toEqual(['studio', 'cast']);
  });

  it('member 404 is not retried', async () => {
    const id = 'cast-no-retry';
    let requests = 0;
    server.use(
      http.get(`${BASE}/v1/studio/cast/${id}`, () => {
        requests += 1;
        return HttpResponse.json(
          { error: 'cast_member_not_found', message: 'missing', status_code: 404 },
          { status: 404 },
        );
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: 1 } } });

    await expect(client.fetchQuery(castMemberQueryOptions(id))).rejects.toThrow();
    expect(requests).toBe(1);
    client.clear();
  });

  it('reconciles the member and cast list after the last queued mutation', async () => {
    const client = new QueryClient();
    client.setQueryData(studioKeys.castMember(member.id), member);
    client.setQueryData(studioKeys.cast(), { pages: [], pageParams: [] });
    reconcileCastMember(client, member.id, { library: false });
    await Promise.resolve();
    expect(client.getQueryState(studioKeys.castMember(member.id))?.isInvalidated).toBe(true);
    expect(client.getQueryState(studioKeys.cast())?.isInvalidated).toBe(true);
    client.clear();
  });

  it('library refresh survives a queued member edit', async () => {
    const queuedMember = makeCastMember({ id: 'cast-library-queued', references: [] });
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    client.setQueryData(studioKeys.castMember(queuedMember.id), queuedMember);
    let releaseAdd!: () => void;
    const addHeld = new Promise<void>((resolve) => {
      releaseAdd = resolve;
    });
    let addSeen!: () => void;
    const seen = new Promise<void>((resolve) => {
      addSeen = resolve;
    });
    server.use(
      http.post(`${BASE}/v1/studio/cast/${queuedMember.id}/references`, async () => {
        addSeen();
        await addHeld;
        return HttpResponse.json(makeCastReference({ id: 'library-held-ref', position: 0 }), {
          status: 201,
        });
      }),
      http.patch(`${BASE}/v1/studio/cast/${queuedMember.id}`, () =>
        HttpResponse.json({ ...queuedMember, name: 'Renamed' }),
      ),
    );
    const spy = vi.spyOn(client, 'invalidateQueries');
    const cache = client.getMutationCache();
    const add = cache.build(client, addCastReferenceMutationOptions(client, queuedMember.id));
    const patch = cache.build(client, patchCastMemberMutationOptions(client, queuedMember.id));
    const addRun = add.execute({ label: 'Face', asset: 'upload:held' });
    const patchRun = patch.execute({ name: 'Renamed' });
    await seen;
    releaseAdd();
    await Promise.all([addRun, patchRun]);
    expect(
      spy.mock.calls.some(
        ([filters]) => JSON.stringify(filters?.queryKey) === JSON.stringify(libraryKeys.lists()),
      ),
    ).toBe(true);
    expect(
      spy.mock.calls.filter(
        ([filters]) =>
          JSON.stringify(filters?.queryKey) ===
          JSON.stringify(studioKeys.castMember(queuedMember.id)),
      ),
    ).toHaveLength(1);
    expect(
      spy.mock.calls.filter(
        ([filters]) => JSON.stringify(filters?.queryKey) === JSON.stringify(studioKeys.cast()),
      ),
    ).toHaveLength(1);
    client.clear();
  });

  it('failed hold write does not refresh the library', async () => {
    const queuedMember = makeCastMember({ id: 'cast-library-failed', references: [] });
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    client.setQueryData(studioKeys.castMember(queuedMember.id), queuedMember);
    let releaseAdd!: () => void;
    const addHeld = new Promise<void>((resolve) => {
      releaseAdd = resolve;
    });
    let addSeen!: () => void;
    const seen = new Promise<void>((resolve) => {
      addSeen = resolve;
    });
    server.use(
      http.post(`${BASE}/v1/studio/cast/${queuedMember.id}/references`, async () => {
        addSeen();
        await addHeld;
        return HttpResponse.json(
          { error: 'asset_not_eligible', message: 'invalid asset', status_code: 409 },
          { status: 409 },
        );
      }),
      http.patch(`${BASE}/v1/studio/cast/${queuedMember.id}`, () =>
        HttpResponse.json({ ...queuedMember, name: 'Renamed' }),
      ),
    );
    const spy = vi.spyOn(client, 'invalidateQueries');
    const cache = client.getMutationCache();
    const add = cache.build(client, addCastReferenceMutationOptions(client, queuedMember.id));
    const patch = cache.build(client, patchCastMemberMutationOptions(client, queuedMember.id));
    const addRun = add.execute({ label: 'Face', asset: 'invalid:asset' });
    const patchRun = patch.execute({ name: 'Renamed' });
    await seen;
    releaseAdd();
    const results = await Promise.allSettled([addRun, patchRun]);
    expect(results[0]?.status).toBe('rejected');
    expect(results[1]?.status).toBe('fulfilled');
    expect(
      spy.mock.calls.some(
        ([filters]) => JSON.stringify(filters?.queryKey) === JSON.stringify(libraryKeys.lists()),
      ),
    ).toBe(false);
    client.clear();
  });

  it('queued moves compose', async () => {
    const queuedMember = makeCastMember({
      id: 'cast-queued-moves',
      references: [
        makeCastReference({ id: 'cover', position: 0 }),
        makeCastReference({ id: 'second', position: 1 }),
        makeCastReference({ id: 'move-target', position: 2 }),
        makeCastReference({ id: 'last', position: 3 }),
      ],
    });
    const client = new QueryClient();
    client.setQueryData(studioKeys.castMember(queuedMember.id), queuedMember);
    const requests: string[][] = [];
    let releaseFirst!: (response: Response) => void;
    let firstSeen!: () => void;
    const firstResponse = new Promise<Response>((resolve) => {
      releaseFirst = resolve;
    });
    const seenFirstRequest = new Promise<void>((resolve) => {
      firstSeen = resolve;
    });
    server.use(
      http.put(
        `${BASE}/v1/studio/cast/${queuedMember.id}/references/order`,
        async ({ request }) => {
          const body = (await request.json()) as { reference_ids: string[] };
          requests.push(body.reference_ids);
          if (requests.length === 1) {
            firstSeen();
            return firstResponse;
          }
          const responseMember = {
            ...queuedMember,
            references: body.reference_ids.map((id, position) => ({
              ...queuedMember.references.find((reference) => reference.id === id)!,
              position,
            })),
          };
          return HttpResponse.json(responseMember);
        },
      ),
    );
    const options = reorderCastReferenceMutationOptions(client, queuedMember.id);
    const mutationCache = client.getMutationCache();
    const first = mutationCache.build(client, options);
    const second = mutationCache.build(client, options);
    const firstRun = first.execute({ referenceId: 'move-target', move: 'earlier' });
    const secondRun = second.execute({ referenceId: 'move-target', move: 'earlier' });

    await seenFirstRequest;
    expect(requests[0]).toEqual(['cover', 'move-target', 'second', 'last']);
    const firstResult = {
      ...queuedMember,
      references: requests[0]!.map((id, position) => ({
        ...queuedMember.references.find((reference) => reference.id === id)!,
        position,
      })),
    };
    releaseFirst(
      new Response(JSON.stringify(firstResult), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    await Promise.all([firstRun, secondRun]);

    expect(requests[1]).toEqual(['move-target', 'cover', 'second', 'last']);
    expect(
      client
        .getQueryData<typeof queuedMember>(studioKeys.castMember(queuedMember.id))
        ?.references.map((reference) => reference.id),
    ).toEqual(['move-target', 'cover', 'second', 'last']);
    client.clear();
  });
});
