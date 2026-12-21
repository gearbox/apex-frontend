import type { components } from '$lib/api/types';

type CastMember = components['schemas']['CastMemberOut'];

export function castCover(member: CastMember) {
  return member.references.find((reference) => reference.position === 0)?.media ?? null;
}
