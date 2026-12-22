import { http, HttpResponse } from 'msw';
import type { components } from '$lib/api/types';
import { casefold, normalizeBlock, normalizeText } from '$lib/studio/normalize';
import { codePointLength } from '$lib/studio/text';
import { STUDIO_LIMITS } from '$lib/studio/limits';
import {
  makeCastLook,
  makeCastMember,
  makeCastMemberSummary,
  makeCastReference,
} from '../factories/studio';
import {
  addMockCastMember,
  getMockCastMember,
  listMockCastMembers,
  mockCastPerformerCount,
  nextMockCastMemberId,
  nextMockCastLookId,
  nextMockCastReferenceId,
  removeMockCastMember,
  resetMockCastStore,
  syncMockCastHolds,
} from '../fixtures/studioCast';
import { getMockLibraryAsset } from '../fixtures/libraryAssets';
import { MOCK_BASE_URL as BASE } from '../config';

type CastMember = components['schemas']['CastMemberOut'];
type CastMemberCreate = components['schemas']['CastMemberCreate'];
type CastReference = components['schemas']['CastReferenceOut'];
type CastReferenceIn = components['schemas']['CastReferenceIn'];
type CastReferencePatch = components['schemas']['CastReferencePatch'];
type CastLookIn = components['schemas']['CastLookIn'];
type CastLookPatch = components['schemas']['CastLookPatch'];

function apiError(status: number, error: string, message: string, detail?: unknown) {
  return HttpResponse.json(
    { error, message, status_code: status, ...(detail === undefined ? {} : { detail }) },
    { status },
  );
}

function issue(path: string, code: string) {
  return { path, code };
}

function castPage(items: CastMember[], url: URL, limitDefault = 30) {
  const requested = Number(url.searchParams.get('limit'));
  const limit =
    Number.isInteger(requested) && requested > 0 ? Math.min(requested, 50) : limitDefault;
  const cursor = url.searchParams.get('cursor');
  const offset = cursor && /^\d+$/u.test(cursor) ? Number(cursor) : 0;
  const pageItems = items.slice(offset, offset + limit);
  const more = offset + pageItems.length < items.length;
  return {
    items: pageItems.map((member) =>
      makeCastMemberSummary({
        id: member.id,
        name: member.name,
        appearance: member.appearance,
        reference_count: member.references.length,
        look_count: member.looks.length,
        cover: member.references.find((reference) => reference.position === 0)?.media ?? null,
        created_at: member.created_at,
        updated_at: member.updated_at,
      }),
    ),
    limit,
    has_more: more,
    next_cursor: more ? String(offset + limit) : null,
  };
}

function validateMember(
  body: CastMemberCreate | components['schemas']['CastMemberPatch'],
): Array<{ path: string; code: string }> {
  const issues: Array<{ path: string; code: string }> = [];
  if ('name' in body && body.name !== undefined) {
    const name = normalizeText(body.name);
    if (!name) issues.push(issue('name', 'empty_after_normalization'));
    else if (codePointLength(name) > STUDIO_LIMITS.castName)
      issues.push(issue('name', 'too_long_after_normalization'));
  }
  if ('appearance' in body && body.appearance != null) {
    const appearance = normalizeText(body.appearance);
    if (codePointLength(appearance) > STUDIO_LIMITS.castAppearance)
      issues.push(issue('appearance', 'too_long_after_normalization'));
  }
  if ('description' in body && body.description != null) {
    const description = normalizeBlock(body.description) ?? '';
    if (codePointLength(description) > STUDIO_LIMITS.castDescription)
      issues.push(issue('description', 'too_long_after_normalization'));
  }
  return issues;
}

function normalizedReferenceLabel(label: string): string {
  return normalizeText(label);
}

function validateReferenceInput(
  input: CastReferenceIn,
  path = '',
): Array<{ path: string; code: string }> {
  const issues: Array<{ path: string; code: string }> = [];
  const labelPath = path ? `${path}.label` : 'label';
  const assetPath = path ? `${path}.asset` : 'asset';
  const label = normalizedReferenceLabel(input.label ?? '');
  if (!label) issues.push(issue(labelPath, 'empty_after_normalization'));
  else if (codePointLength(label) > STUDIO_LIMITS.castReferenceLabel)
    issues.push(issue(labelPath, 'too_long_after_normalization'));
  if (typeof input.asset !== 'string' || !/^(upload|output):[A-Za-z0-9_-]+$/u.test(input.asset))
    issues.push(issue(assetPath, 'invalid_asset_ref'));
  return issues;
}

function assetEligibility(assetRef: string) {
  if (!/^(upload|output):[A-Za-z0-9_-]+$/u.test(assetRef))
    return apiError(422, 'document_invalid', 'The asset reference is invalid.', {
      issues: [issue('asset', 'invalid_asset_ref')],
    });
  const item = getMockLibraryAsset(assetRef);
  if (!item) return apiError(404, 'asset_not_found', 'Asset not found.');
  if (/(?:_|-)(?:sm|md|thumb|thumbnail)$/iu.test(assetRef))
    return apiError(422, 'asset_not_eligible', 'A derivative cannot be used as a reference.', {
      reason: 'derivative',
    });
  if (item.media.media_type !== 'image' || !item.media.original.content_type.startsWith('image/'))
    return apiError(422, 'asset_not_eligible', 'Only images can be references.', {
      reason: 'media_kind_not_accepted',
    });
  if (item.source === 'output' && !item.job_id)
    return apiError(422, 'asset_not_eligible', 'This generation is unavailable.', {
      reason: 'job_not_available',
    });
  return null;
}

function uniqueNameError(name: string, currentId?: string) {
  return listMockCastMembers().some(
    (member) => member.id !== currentId && casefold(member.name) === casefold(name),
  );
}

function labelTaken(member: CastMember, label: string, currentId?: string) {
  return member.references.some(
    (reference) => reference.id !== currentId && casefold(reference.label) === casefold(label),
  );
}

function lookNameTaken(member: CastMember, name: string, currentId?: string): boolean {
  const normalized = casefold(normalizeText(name));
  return member.looks.some(
    (look) => look.id !== currentId && casefold(normalizeText(look.name)) === normalized,
  );
}

function validateLookReferences(
  member: CastMember,
  ids: string[],
): Array<{ path: string; code: string }> {
  if (ids.length === 0) return [issue('reference_ids', 'empty')];
  const issues: Array<{ path: string; code: string }> = [];
  const seen = new Set<string>();
  const validIds = new Set(member.references.map((reference) => reference.id));
  ids.forEach((id, index) => {
    if (seen.has(id)) issues.push(issue(`reference_ids[${index}]`, 'duplicate_reference'));
    seen.add(id);
    if (!validIds.has(id)) issues.push(issue(`reference_ids[${index}]`, 'reference_not_found'));
  });
  return issues;
}

function orderLookReferences(member: CastMember, ids: string[]): string[] {
  const selected = new Set(ids);
  return [...member.references]
    .sort((a, b) => a.position - b.position)
    .filter((reference) => selected.has(reference.id))
    .map((reference) => reference.id);
}

function sortMemberLooks(member: CastMember): void {
  member.looks = member.looks
    .map((look, index) => ({ look, index, key: casefold(normalizeText(look.name)) }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.index - b.index))
    .map(({ look }) => look);
}

function referenceFromInput(input: CastReferenceIn, position: number): CastReference {
  const asset = getMockLibraryAsset(input.asset);
  return makeCastReference({
    id: nextMockCastReferenceId(),
    label: normalizedReferenceLabel(input.label),
    position,
    asset: input.asset,
    media: asset!.media,
  });
}

export function resetStudioCastMockStore(): void {
  resetMockCastStore();
}

export const castListNextPageErrorHandler = http.get(`${BASE}/v1/studio/cast`, ({ request }) => {
  const url = new URL(request.url);
  if (!url.searchParams.has('cursor'))
    return HttpResponse.json(castPage(listMockCastMembers(), url));
  return apiError(503, 'service_unavailable', 'The next cast page failed.');
});

export const castReferenceAttachErrorHandler = http.post(
  `${BASE}/v1/studio/cast/:member_id/references`,
  () =>
    apiError(409, 'cast_limit_reached', 'The reference limit has been reached.', {
      kind: 'references',
      limit: 12,
    }),
);

export const castInvalidOrderHandler = http.put(
  `${BASE}/v1/studio/cast/:member_id/references/order`,
  () => apiError(422, 'invalid_order', 'Reference order changed.'),
);

export const castMemberInUseHandler = http.delete(`${BASE}/v1/studio/cast/:member_id`, () =>
  apiError(409, 'cast_member_in_use', 'This member is in use.', {
    blockers: [{ code: 'artists', count: 1 }],
  }),
);

export const castLookNameTakenHandler = http.post(`${BASE}/v1/studio/cast/:member_id/looks`, () =>
  apiError(409, 'cast_look_name_taken', 'This look name is already in use.'),
);

export const castLookNotFoundHandler = http.all(
  `${BASE}/v1/studio/cast/:member_id/looks/:look_id`,
  () => apiError(404, 'cast_look_not_found', 'Look not found.'),
);

export const performerLinkErrorHandler = http.patch(`${BASE}/v1/studio/artists/:artist_id`, () =>
  apiError(404, 'cast_member_not_found', 'Cast member not found.'),
);

export const studioCastHandlers = [
  http.get(`${BASE}/v1/studio/cast`, ({ request }) => {
    const url = new URL(request.url);
    const holding = url.searchParams.get('holding');
    if (holding && !/^(upload|output):[A-Za-z0-9_-]+$/u.test(holding))
      return apiError(400, 'invalid_asset_ref', 'The asset reference is invalid.');
    const members = listMockCastMembers().filter(
      (member) => !holding || member.references.some((reference) => reference.asset === holding),
    );
    return HttpResponse.json(castPage(members, url));
  }),
  http.post(`${BASE}/v1/studio/cast`, async ({ request }) => {
    const body = (await request.json()) as CastMemberCreate;
    const issues = validateMember(body);
    for (const [index, reference] of (body.references ?? []).entries())
      issues.push(...validateReferenceInput(reference, `references[${index}]`));
    if (issues.length)
      return apiError(422, 'document_invalid', 'The cast member is invalid.', { issues });
    const name = normalizeText(body.name);
    if (uniqueNameError(name))
      return apiError(409, 'cast_name_taken', 'A cast member with this name already exists.');
    if (listMockCastMembers().length >= STUDIO_LIMITS.castMembersPerUser)
      return apiError(409, 'cast_limit_reached', 'The cast member limit has been reached.', {
        kind: 'members',
        limit: 50,
      });
    const incoming = body.references ?? [];
    if (incoming.length > STUDIO_LIMITS.castReferences)
      return apiError(409, 'cast_limit_reached', 'The reference limit has been reached.', {
        kind: 'references',
        limit: 12,
      });
    for (const reference of incoming) {
      const failure = assetEligibility(reference.asset);
      if (failure) return failure;
    }
    const labels = new Set<string>();
    for (const reference of incoming) {
      const label = casefold(normalizedReferenceLabel(reference.label));
      if (labels.has(label))
        return apiError(409, 'cast_label_taken', 'This label is already in use.');
      labels.add(label);
    }
    const now = new Date().toISOString();
    const member = makeCastMember({
      id: nextMockCastMemberId(),
      name,
      appearance: body.appearance == null ? null : normalizeText(body.appearance) || null,
      description: normalizeBlock(body.description),
      references: incoming.map(referenceFromInput),
      created_at: now,
      updated_at: now,
    });
    addMockCastMember(member);
    return HttpResponse.json(member, { status: 201 });
  }),
  http.get(`${BASE}/v1/studio/cast/:member_id`, ({ params }) => {
    const member = getMockCastMember(String(params.member_id));
    return member
      ? HttpResponse.json(member)
      : apiError(404, 'cast_member_not_found', 'Cast member not found.');
  }),
  http.patch(`${BASE}/v1/studio/cast/:member_id`, async ({ params, request }) => {
    const member = getMockCastMember(String(params.member_id));
    if (!member) return apiError(404, 'cast_member_not_found', 'Cast member not found.');
    const patch = (await request.json()) as components['schemas']['CastMemberPatch'];
    const issues = validateMember(patch);
    if (issues.length)
      return apiError(422, 'document_invalid', 'The cast member is invalid.', { issues });
    const name = patch.name === undefined ? member.name : normalizeText(patch.name);
    if (patch.name !== undefined && uniqueNameError(name, member.id))
      return apiError(409, 'cast_name_taken', 'A cast member with this name already exists.');
    Object.assign(member, {
      ...(patch.name !== undefined ? { name } : {}),
      ...(patch.appearance !== undefined
        ? { appearance: patch.appearance === null ? null : normalizeText(patch.appearance) || null }
        : {}),
      ...(patch.description !== undefined
        ? { description: normalizeBlock(patch.description) }
        : {}),
      updated_at: new Date().toISOString(),
    });
    return HttpResponse.json(member);
  }),
  http.delete(`${BASE}/v1/studio/cast/:member_id`, ({ params }) => {
    const member = getMockCastMember(String(params.member_id));
    if (!member) return apiError(404, 'cast_member_not_found', 'Cast member not found.');
    const blockers = mockCastPerformerCount(member.id);
    if (blockers > 0)
      return apiError(409, 'cast_member_in_use', 'The cast member performs an artist.', {
        blockers: [{ code: 'artists', count: blockers }],
      });
    removeMockCastMember(member.id);
    return new HttpResponse(null, { status: 204 });
  }),
  http.post(`${BASE}/v1/studio/cast/:member_id/references`, async ({ params, request }) => {
    const member = getMockCastMember(String(params.member_id));
    if (!member) return apiError(404, 'cast_member_not_found', 'Cast member not found.');
    const body = (await request.json()) as CastReferenceIn;
    const issues = validateReferenceInput(body);
    if (issues.length)
      return apiError(422, 'document_invalid', 'The reference is invalid.', { issues });
    const label = normalizedReferenceLabel(body.label);
    if (labelTaken(member, label))
      return apiError(409, 'cast_label_taken', 'This label is already in use.');
    if (member.references.length >= STUDIO_LIMITS.castReferences)
      return apiError(409, 'cast_limit_reached', 'The reference limit has been reached.', {
        kind: 'references',
        limit: 12,
      });
    const failure = assetEligibility(body.asset);
    if (failure) return failure;
    const reference = referenceFromInput(body, member.references.length);
    member.references.push(reference);
    syncMockCastHolds();
    return HttpResponse.json(reference, { status: 201 });
  }),
  http.patch(
    `${BASE}/v1/studio/cast/:member_id/references/:reference_id`,
    async ({ params, request }) => {
      const member = getMockCastMember(String(params.member_id));
      if (!member) return apiError(404, 'cast_member_not_found', 'Cast member not found.');
      const index = member.references.findIndex(
        (reference) => reference.id === params.reference_id,
      );
      if (index < 0) return apiError(404, 'cast_reference_not_found', 'Reference not found.');
      const patch = (await request.json()) as CastReferencePatch;
      const old = member.references[index]!;
      const label = patch.label === undefined ? old.label : normalizedReferenceLabel(patch.label);
      if (patch.label !== undefined) {
        const issues = validateReferenceInput({ label, asset: patch.asset ?? old.asset });
        if (issues.some((item) => item.path === 'label'))
          return apiError(422, 'document_invalid', 'The label is invalid.', { issues });
        if (labelTaken(member, label, old.id))
          return apiError(409, 'cast_label_taken', 'This label is already in use.');
      }
      const asset = patch.asset ?? old.asset;
      if (patch.asset !== undefined) {
        const failure = assetEligibility(asset);
        if (failure) return failure;
      }
      const next = makeCastReference({
        ...old,
        label,
        asset,
        media: getMockLibraryAsset(asset)!.media,
      });
      member.references[index] = next;
      if (asset !== old.asset) syncMockCastHolds();
      return HttpResponse.json(next);
    },
  ),
  http.delete(`${BASE}/v1/studio/cast/:member_id/references/:reference_id`, ({ params }) => {
    const member = getMockCastMember(String(params.member_id));
    if (!member) return apiError(404, 'cast_member_not_found', 'Cast member not found.');
    const index = member.references.findIndex((reference) => reference.id === params.reference_id);
    if (index < 0) return apiError(404, 'cast_reference_not_found', 'Reference not found.');
    const [removed] = member.references.splice(index, 1);
    member.references = member.references.map((reference, position) => ({
      ...reference,
      position,
    }));
    member.looks = member.looks.map((look) => ({
      ...look,
      reference_ids: look.reference_ids.filter((id) => id !== removed!.id),
    }));
    syncMockCastHolds();
    return new HttpResponse(null, { status: 204 });
  }),
  http.put(`${BASE}/v1/studio/cast/:member_id/references/order`, async ({ params, request }) => {
    const member = getMockCastMember(String(params.member_id));
    if (!member) return apiError(404, 'cast_member_not_found', 'Cast member not found.');
    const body = (await request.json()) as components['schemas']['CastReferenceOrder'];
    const current = [...member.references]
      .sort((a, b) => a.position - b.position)
      .map((reference) => reference.id);
    if (
      body.reference_ids.length !== current.length ||
      new Set(body.reference_ids).size !== current.length ||
      body.reference_ids.some((id) => !current.includes(id))
    )
      return apiError(422, 'invalid_order', 'Reference order changed.');
    const byId = new Map(member.references.map((reference) => [reference.id, reference]));
    member.references = body.reference_ids.map((id, position) => ({ ...byId.get(id)!, position }));
    return HttpResponse.json(member);
  }),
  http.post(`${BASE}/v1/studio/cast/:member_id/looks`, async ({ params, request }) => {
    const member = getMockCastMember(String(params.member_id));
    if (!member) return apiError(404, 'cast_member_not_found', 'Cast member not found.');
    const body = (await request.json()) as CastLookIn;
    const name = normalizeText(body.name ?? '');
    const issues: Array<{ path: string; code: string }> = [];
    if (!name) issues.push(issue('name', 'empty_after_normalization'));
    else if (codePointLength(name) > STUDIO_LIMITS.castLookName)
      issues.push(issue('name', 'too_long_after_normalization'));
    issues.push(
      ...validateLookReferences(
        member,
        Array.isArray(body.reference_ids) ? body.reference_ids : [],
      ),
    );
    if (issues.length) return apiError(422, 'document_invalid', 'The look is invalid.', { issues });
    if (lookNameTaken(member, name))
      return apiError(409, 'cast_look_name_taken', 'This look name is already in use.');
    if (member.looks.length >= STUDIO_LIMITS.castLooks)
      return apiError(409, 'cast_limit_reached', 'The look limit has been reached.', {
        kind: 'looks',
        limit: STUDIO_LIMITS.castLooks,
      });
    const look = makeCastLook({
      id: nextMockCastLookId(),
      name,
      reference_ids: orderLookReferences(member, body.reference_ids),
    });
    member.looks.push(look);
    sortMemberLooks(member);
    return HttpResponse.json(look, { status: 201 });
  }),
  http.patch(`${BASE}/v1/studio/cast/:member_id/looks/:look_id`, async ({ params, request }) => {
    const member = getMockCastMember(String(params.member_id));
    if (!member) return apiError(404, 'cast_member_not_found', 'Cast member not found.');
    const look = member.looks.find((item) => item.id === params.look_id);
    if (!look) return apiError(404, 'cast_look_not_found', 'Look not found.');
    const patch = (await request.json()) as CastLookPatch;
    const name = patch.name === undefined ? look.name : normalizeText(patch.name);
    const issues: Array<{ path: string; code: string }> = [];
    if (patch.name !== undefined) {
      if (!name) issues.push(issue('name', 'empty_after_normalization'));
      else if (codePointLength(name) > STUDIO_LIMITS.castLookName)
        issues.push(issue('name', 'too_long_after_normalization'));
    }
    if (patch.reference_ids !== undefined)
      issues.push(...validateLookReferences(member, patch.reference_ids));
    if (issues.length) return apiError(422, 'document_invalid', 'The look is invalid.', { issues });
    if (patch.name !== undefined && lookNameTaken(member, name, look.id))
      return apiError(409, 'cast_look_name_taken', 'This look name is already in use.');
    if (patch.name !== undefined) look.name = name;
    if (patch.reference_ids !== undefined)
      look.reference_ids = orderLookReferences(member, patch.reference_ids);
    sortMemberLooks(member);
    return HttpResponse.json(look);
  }),
  http.delete(`${BASE}/v1/studio/cast/:member_id/looks/:look_id`, ({ params }) => {
    const member = getMockCastMember(String(params.member_id));
    if (!member) return apiError(404, 'cast_member_not_found', 'Cast member not found.');
    const index = member.looks.findIndex((look) => look.id === params.look_id);
    if (index < 0) return apiError(404, 'cast_look_not_found', 'Look not found.');
    member.looks.splice(index, 1);
    return new HttpResponse(null, { status: 204 });
  }),
];
