import { afterEach, describe, expect, it } from 'vitest';
import apiClient from '$lib/api/client';
import { makeLibraryAssetItem } from '../factories/library';
import { makeCastLook, makeCastMember, makeCastReference } from '../factories/studio';
import { registerMockLibraryAsset, getMockLibraryAsset } from '../fixtures/libraryAssets';
import { addMockCastMember } from '../fixtures/studioCast';
import { server } from '../server';
import {
  castInvalidOrderHandler,
  castListNextPageErrorHandler,
  castMemberInUseHandler,
  castLookNameTakenHandler,
  castLookNotFoundHandler,
  castReferenceAttachErrorHandler,
  performerLinkErrorHandler,
  resetStudioCastMockStore,
} from './studio-cast';

afterEach(() => resetStudioCastMockStore());

describe('studio cast handlers', () => {
  it('normalizes names, rejects casefold duplicates, and holds/relinquishes reference assets', async () => {
    const asset = makeLibraryAssetItem({
      asset_ref: 'upload:cast_test',
      source: 'upload',
      job_id: null,
    });
    registerMockLibraryAsset(asset);
    const created = await apiClient.POST('/v1/studio/cast', {
      body: { name: '  Mira   Vale ', appearance: null, description: null },
    });
    expect(created.response.status).toBe(201);
    const memberId = created.data?.id;
    expect(created.data?.name).toBe('Mira Vale');
    if (!memberId) return;

    const duplicate = await apiClient.POST('/v1/studio/cast', {
      body: { name: 'mira vale', appearance: null, description: null },
    });
    expect(duplicate.error).toMatchObject({ error: 'cast_name_taken' });
    const added = await apiClient.POST('/v1/studio/cast/{member_id}/references', {
      params: { path: { member_id: memberId } },
      body: { label: 'Face', asset: asset.asset_ref },
    });
    expect(added.response.status).toBe(201);
    expect(getMockLibraryAsset(asset.asset_ref)?.held).toBe(true);
    const deleted = await apiClient.DELETE(
      '/v1/studio/cast/{member_id}/references/{reference_id}',
      {
        params: { path: { member_id: memberId, reference_id: added.data!.id } },
      },
    );
    expect(deleted.response.status).toBe(204);
    expect(getMockLibraryAsset(asset.asset_ref)?.held).toBe(false);
  });

  it('refuses to delete a member named by an artist', async () => {
    const member = makeCastMember({ id: '00000000-0000-4000-8000-000000000090' });
    addMockCastMember(member);
    const linked = await apiClient.POST('/v1/studio/artists', {
      body: {
        name: 'Artist linked to cast',
        persona: null,
        voice_notes: null,
        default_language: null,
        aesthetic_references: [],
        style_tags: [],
        global_avoid: [],
        performer_cast_member_id: member.id,
      },
    });
    expect(linked.response.status).toBe(201);
    const result = await apiClient.DELETE('/v1/studio/cast/{member_id}', {
      params: { path: { member_id: member.id } },
    });
    expect(result.error).toMatchObject({ error: 'cast_member_in_use' });
  });

  it('stores looks in reference position and casefolded name order', async () => {
    const first = makeCastReference({ id: 'ref-first', position: 0 });
    const second = makeCastReference({ id: 'ref-second', position: 1 });
    const member = makeCastMember({
      id: '00000000-0000-4000-8000-000000000093',
      references: [second, first],
    });
    addMockCastMember(member);

    const created = await apiClient.POST('/v1/studio/cast/{member_id}/looks', {
      params: { path: { member_id: member.id } },
      body: { name: '  Stage   era ', reference_ids: [second.id, first.id] },
    });
    expect(created.response.status).toBe(201);
    expect(created.data).toMatchObject({ name: 'Stage era', reference_ids: [first.id, second.id] });

    const earlier = await apiClient.POST('/v1/studio/cast/{member_id}/looks', {
      params: { path: { member_id: member.id } },
      body: { name: 'Bald', reference_ids: [second.id] },
    });
    expect(earlier.response.status).toBe(201);
    const detail = await apiClient.GET('/v1/studio/cast/{member_id}', {
      params: { path: { member_id: member.id } },
    });
    expect(detail.data?.looks.map((look) => look.name)).toEqual(['Bald', 'Stage era']);
    const duplicate = await apiClient.POST('/v1/studio/cast/{member_id}/looks', {
      params: { path: { member_id: member.id } },
      body: { name: 'bald', reference_ids: [first.id] },
    });
    expect(duplicate.error).toMatchObject({ error: 'cast_look_name_taken' });
  });

  it('reports all look reference issues and rejects empty reference sets on patch', async () => {
    const ref = makeCastReference({ id: 'look-ref', position: 0 });
    const member = makeCastMember({
      id: '00000000-0000-4000-8000-000000000094',
      references: [ref],
    });
    addMockCastMember(member);
    const invalid = await apiClient.POST('/v1/studio/cast/{member_id}/looks', {
      params: { path: { member_id: member.id } },
      body: { name: '   ', reference_ids: [ref.id, ref.id, 'not-a-member-reference'] },
    });
    expect(invalid.error).toMatchObject({
      error: 'document_invalid',
      detail: {
        issues: [
          { path: 'name', code: 'empty_after_normalization' },
          { path: 'reference_ids[1]', code: 'duplicate_reference' },
          { path: 'reference_ids[2]', code: 'reference_not_found' },
        ],
      },
    });
    const created = await apiClient.POST('/v1/studio/cast/{member_id}/looks', {
      params: { path: { member_id: member.id } },
      body: { name: 'Stage', reference_ids: [ref.id] },
    });
    const empty = await apiClient.PATCH('/v1/studio/cast/{member_id}/looks/{look_id}', {
      params: { path: { member_id: member.id, look_id: created.data!.id } },
      body: { reference_ids: [] },
    });
    expect(empty.error).toMatchObject({
      error: 'document_invalid',
      detail: { issues: [{ path: 'reference_ids', code: 'empty' }] },
    });
  });

  it('enforces the 12 look cap and returns 404 for a look on another member', async () => {
    const ref = makeCastReference({ id: 'look-cap-ref', position: 0 });
    const member = makeCastMember({
      id: '00000000-0000-4000-8000-000000000095',
      references: [ref],
      looks: Array.from({ length: 12 }, (_, index) =>
        makeCastLook({ id: `look-${index}`, name: `Look ${index}`, reference_ids: [ref.id] }),
      ),
    });
    addMockCastMember(member);
    const capped = await apiClient.POST('/v1/studio/cast/{member_id}/looks', {
      params: { path: { member_id: member.id } },
      body: { name: 'Extra', reference_ids: [ref.id] },
    });
    expect(capped.error).toMatchObject({ error: 'cast_limit_reached', detail: { kind: 'looks' } });
    const missing = await apiClient.DELETE('/v1/studio/cast/{member_id}/looks/{look_id}', {
      params: { path: { member_id: member.id, look_id: 'another-members-look' } },
    });
    expect(missing.error).toMatchObject({ error: 'cast_look_not_found' });
  });

  it('exports named handlers for cursor, look, attach, order, blocker, and link failures', async () => {
    const memberId = '00000000-0000-4000-8000-000000000092';
    server.use(
      castListNextPageErrorHandler,
      castReferenceAttachErrorHandler,
      castInvalidOrderHandler,
      castMemberInUseHandler,
      castLookNameTakenHandler,
      castLookNotFoundHandler,
      performerLinkErrorHandler,
    );
    const page = await apiClient.GET('/v1/studio/cast', {
      params: { query: { limit: 30, cursor: '1' } },
    });
    expect(page.error).toMatchObject({ error: 'service_unavailable' });
    const attach = await apiClient.POST('/v1/studio/cast/{member_id}/references', {
      params: { path: { member_id: memberId } },
      body: { label: 'Face', asset: 'upload:portrait' },
    });
    expect(attach.error).toMatchObject({ error: 'cast_limit_reached' });
    const order = await apiClient.PUT('/v1/studio/cast/{member_id}/references/order', {
      params: { path: { member_id: memberId } },
      body: { reference_ids: [] },
    });
    expect(order.error).toMatchObject({ error: 'invalid_order' });
    const deletion = await apiClient.DELETE('/v1/studio/cast/{member_id}', {
      params: { path: { member_id: memberId } },
    });
    expect(deletion.error).toMatchObject({ error: 'cast_member_in_use' });
    const link = await apiClient.PATCH('/v1/studio/artists/{artist_id}', {
      params: { path: { artist_id: 'artist-override' } },
      body: { performer_cast_member_id: memberId },
    });
    expect(link.error).toMatchObject({ error: 'cast_member_not_found' });
    const taken = await apiClient.POST('/v1/studio/cast/{member_id}/looks', {
      params: { path: { member_id: memberId } },
      body: { name: 'Stage', reference_ids: ['ref'] },
    });
    expect(taken.error).toMatchObject({ error: 'cast_look_name_taken' });
    const missing = await apiClient.DELETE('/v1/studio/cast/{member_id}/looks/{look_id}', {
      params: { path: { member_id: memberId, look_id: 'deleted' } },
    });
    expect(missing.error).toMatchObject({ error: 'cast_look_not_found' });
  });
});
