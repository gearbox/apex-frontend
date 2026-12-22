import type { components } from '$lib/api/types';
import type { MockCastMember } from '../factories/studio';
import { setMockLibraryAssetCastHolders } from './libraryAssets';

type Artist = components['schemas']['ArtistOut'];

let members: MockCastMember[] = [];
let nextMemberId = 1;
let nextReferenceId = 1;
let nextLookId = 1;
let performerByArtist = new Map<string, string>();
let heldAssetRefs = new Set<string>();

export function listMockCastMembers(): MockCastMember[] {
  return members;
}

export function getMockCastMember(id: string): MockCastMember | undefined {
  return members.find((member) => member.id === id);
}

export function addMockCastMember(member: MockCastMember): void {
  members.unshift(member);
  syncMockCastHolds();
}

export function removeMockCastMember(id: string): void {
  members = members.filter((member) => member.id !== id);
  syncMockCastHolds();
}

export function nextMockCastMemberId(): string {
  return `00000000-0000-4000-8000-${String(nextMemberId++).padStart(12, '0')}`;
}

export function nextMockCastReferenceId(): string {
  return `00000000-0000-4000-8001-${String(nextReferenceId++).padStart(12, '0')}`;
}

export function nextMockCastLookId(): string {
  return `00000000-0000-4000-8002-${String(nextLookId++).padStart(12, '0')}`;
}

export function setMockCastPerformer(artistId: string, memberId: string | null): void {
  if (memberId) performerByArtist.set(artistId, memberId);
  else performerByArtist.delete(artistId);
}

export function mockCastPerformerCount(memberId: string): number {
  return [...performerByArtist.values()].filter((id) => id === memberId).length;
}

export function setMockCastMemberPerformer(artist: Artist): void {
  setMockCastPerformer(artist.id, artist.performer_cast_member_id);
}

export function syncMockCastHolds(): void {
  const counts = new Map<string, number>();
  for (const member of members) {
    for (const reference of member.references) {
      counts.set(reference.asset, (counts.get(reference.asset) ?? 0) + 1);
    }
  }
  for (const ref of heldAssetRefs) setMockLibraryAssetCastHolders(ref, counts.get(ref) ?? 0);
  for (const [ref, count] of counts) setMockLibraryAssetCastHolders(ref, count);
  heldAssetRefs = new Set(counts.keys());
}

export function resetMockCastStore(): void {
  for (const ref of heldAssetRefs) setMockLibraryAssetCastHolders(ref, 0);
  members = [];
  nextMemberId = 1;
  nextReferenceId = 1;
  nextLookId = 1;
  performerByArtist = new Map();
  heldAssetRefs = new Set();
}
