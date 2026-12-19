import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { MOCK_BASE_URL as BASE } from '../../mocks/config';
import {
  applyReferenceRemoved,
  castListInfiniteQueryOptions,
  reconcileCastMember,
  reorderedIds,
  reorderCastReferenceMutationOptions,
} from './studioCast';
import { studioKeys, studioScopes } from './studio';
import { studioMutationKeys } from './studioTracks';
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
