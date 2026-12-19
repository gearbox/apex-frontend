import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/svelte-query';
import {
  applyReferenceRemoved,
  castListInfiniteQueryOptions,
  reconcileCastMember,
  reorderedIds,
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
});
