import { describe, expect, it } from 'vitest';
import { ApiRequestError } from '$lib/api/errors';
import { castMemberSaveError, castReferenceError } from './castErrors';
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
});
