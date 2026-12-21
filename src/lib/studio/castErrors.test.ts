import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '$lib/api/errors';
import {
  castLookError,
  castMemberSaveError,
  castReferenceError,
  isCastLookNotFound,
} from './castErrors';
import * as m from '$paraglide/messages';

const apiError = (error: string, status_code: number, detail?: unknown) =>
  new ApiRequestError({
    error,
    message: 'failure',
    status_code,
    ...(detail === undefined ? {} : { detail }),
  });

describe('cast error mapping', () => {
  it('maps every server field issue and name conflicts', () => {
    const validation = castMemberSaveError(
      apiError('document_invalid', 422, {
        issues: [
          { path: 'name', code: 'too_long_after_normalization' },
          { path: 'appearance', code: 'too_long_after_normalization' },
          { path: 'description', code: 'too_long_after_normalization' },
        ],
      }),
    );
    expect(Object.keys(validation.fields)).toEqual(['name', 'appearance', 'description']);
    expect(castMemberSaveError(apiError('cast_name_taken', 409)).fields.name).toBe(
      m.studio_cast_name_taken(),
    );
  });

  it('maps member cap as a form message and label conflict to the label field', () => {
    expect(
      castMemberSaveError(apiError('cast_limit_reached', 409, { kind: 'members' })).message,
    ).toBe(m.studio_cast_members_limit({ count: '50' }));
    expect(castReferenceError(apiError('cast_label_taken', 409))).toMatchObject({
      field: 'label',
      fields: { label: m.studio_cast_label_taken() },
    });
  });

  it('maps look conflicts, validation issues, stale references and the look cap', () => {
    expect(castLookError(apiError('cast_look_name_taken', 409)).fields.name).toBe(
      m.studio_cast_look_name_taken(),
    );
    const invalid = castLookError(
      apiError('document_invalid', 422, {
        issues: [
          { path: 'name', code: 'empty_after_normalization' },
          { path: 'name', code: 'too_long_after_normalization' },
          { path: 'reference_ids[0]', code: 'reference_not_found' },
          { path: 'reference_ids[1]', code: 'duplicate_reference' },
        ],
      }),
    );
    expect(invalid.fields.name).toBe(`${m.studio_issue_empty()} ${m.studio_issue_too_long()}`);
    expect(invalid.fields.references).toBe(m.studio_cast_look_references_changed());
    expect(invalid.refetchMember).toBe(true);
    expect(castLookError(apiError('cast_limit_reached', 409, { kind: 'looks' })).message).toBe(
      m.studio_cast_looks_limit({ count: '12' }),
    );
  });

  it('shows unmapped look issues alongside mapped field issues', () => {
    const result = castLookError(
      apiError('document_invalid', 422, {
        issues: [
          { path: 'name', code: 'empty_after_normalization' },
          { path: 'look', code: 'too_long_after_normalization' },
        ],
      }),
    );
    expect(result.fields.name).toBe(m.studio_issue_empty());
    expect(result.message).toBe(m.studio_issue_too_long());
  });

  it('recognizes only missing looks as cast look not found', () => {
    expect(isCastLookNotFound(apiError('cast_look_not_found', 404))).toBe(true);
    expect(isCastLookNotFound(apiError('cast_member_not_found', 404))).toBe(false);
  });
});
