import { ApiRequestError } from '$lib/api/errors';
import {
  detailObject,
  fieldIssues,
  isHandledGlobally,
  issueMessage,
  studioError,
  validationIssues,
} from '$lib/studio/formErrors';
import { STUDIO_LIMITS } from '$lib/studio/limits';
import * as m from '$paraglide/messages';

export type CastField = 'name' | 'appearance' | 'description' | 'label' | 'asset';
export type CastLookField = 'name' | 'references';
type MemberSaveResult = { fields: Partial<Record<CastField, string>>; message: string };

function code(error: unknown): string {
  return studioError(error)?.error ?? '';
}

function issuesFor(error: unknown, fields: CastField[]): Partial<Record<CastField, string>> {
  const issues = validationIssues(error);
  return Object.fromEntries(
    fields.flatMap((field) => {
      const messages = fieldIssues(issues, field).map(issueMessage);
      return messages.length ? [[field, messages.join(' ')]] : [];
    }),
  ) as Partial<Record<CastField, string>>;
}

export function castMemberSaveError(error: unknown): MemberSaveResult {
  if (error == null || isHandledGlobally(error)) return { fields: {}, message: '' };
  const apiError = studioError(error);
  if (apiError?.status_code === 422 && apiError.error === 'document_invalid') {
    return {
      fields: issuesFor(error, ['name', 'appearance', 'description']),
      message: '',
    };
  }
  if (code(error) === 'cast_name_taken') {
    return { fields: { name: m.studio_cast_name_taken() }, message: '' };
  }
  const detail = detailObject(error);
  if (code(error) === 'cast_limit_reached' && detail.kind === 'members') {
    return { fields: {}, message: m.studio_cast_members_limit({ count: '50' }) };
  }
  return { fields: {}, message: m.studio_cast_save_error() };
}

export function castReferenceError(error: unknown): {
  field?: 'label' | 'asset';
  fields?: Partial<Record<'label' | 'asset', string>>;
  message: string;
} {
  if (error == null || isHandledGlobally(error)) return { message: '' };
  const apiError = studioError(error);
  if (apiError?.status_code === 422 && apiError.error === 'document_invalid') {
    const fields = issuesFor(error, ['label', 'asset']);
    return {
      fields,
      ...(fields.label
        ? { field: 'label' as const }
        : fields.asset
          ? { field: 'asset' as const }
          : {}),
      message:
        [fields.label, fields.asset].filter(Boolean).join(' ') || m.studio_cast_reference_error(),
    };
  }
  const detail = detailObject(error);
  switch (code(error)) {
    case 'cast_label_taken':
      return {
        field: 'label',
        fields: { label: m.studio_cast_label_taken() },
        message: m.studio_cast_label_taken(),
      };
    case 'cast_limit_reached':
      return detail.kind === 'references'
        ? { message: m.studio_cast_references_limit({ count: '12' }) }
        : { message: m.studio_cast_reference_error() };
    case 'asset_not_eligible':
      switch (detail.reason) {
        case 'derivative':
          return {
            field: 'asset',
            fields: { asset: m.studio_cast_asset_derivative() },
            message: m.studio_cast_asset_derivative(),
          };
        case 'media_kind_not_accepted':
          return {
            field: 'asset',
            fields: { asset: m.studio_cast_asset_images_only() },
            message: m.studio_cast_asset_images_only(),
          };
        case 'job_not_available':
          return {
            field: 'asset',
            fields: { asset: m.studio_cast_asset_generation_unavailable() },
            message: m.studio_cast_asset_generation_unavailable(),
          };
      }
      return {
        field: 'asset',
        fields: { asset: m.studio_cast_reference_error() },
        message: m.studio_cast_reference_error(),
      };
    case 'asset_not_found':
      return {
        field: 'asset',
        fields: { asset: m.studio_cast_asset_missing() },
        message: m.studio_cast_asset_missing(),
      };
    case 'cast_reference_not_found':
      return { message: m.studio_cast_reference_removed() };
    default:
      return { message: m.studio_cast_reference_error() };
  }
}

export function castDeleteError(error: unknown): { blockers: number | null; message: string } {
  if (error == null || isHandledGlobally(error)) return { blockers: null, message: '' };
  const apiError = studioError(error);
  if (apiError?.error === 'cast_member_in_use') {
    const blockers = Array.isArray(detailObject(error).blockers)
      ? (detailObject(error).blockers as Array<{ code?: unknown; count?: unknown }>).find(
          (item) => item.code === 'artists' && typeof item.count === 'number',
        )?.count
      : undefined;
    return {
      blockers: typeof blockers === 'number' ? blockers : null,
      message: m.studio_cast_member_in_use(),
    };
  }
  return { blockers: null, message: m.studio_cast_delete_error() };
}

export function castReorderError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  return code(error) === 'invalid_order'
    ? m.studio_cast_order_changed()
    : m.studio_cast_reference_error();
}

export function isInvalidOrder(error: unknown): boolean {
  return code(error) === 'invalid_order';
}

export function isCastReferenceNotFound(error: unknown): boolean {
  return code(error) === 'cast_reference_not_found';
}

export function isCastMemberInUse(error: unknown): boolean {
  const apiError = studioError(error);
  return apiError?.status_code === 409 && apiError.error === 'cast_member_in_use';
}

export function performerLinkError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  return code(error) === 'cast_member_not_found'
    ? m.studio_cast_performer_unavailable()
    : m.studio_cast_performer_error();
}

export function isCastMemberNotFound(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    error.status_code === 404 &&
    error.error === 'cast_member_not_found'
  );
}

export function castLookError(error: unknown): {
  fields: Partial<Record<CastLookField, string>>;
  message: string;
  refetchMember: boolean;
} {
  if (error == null || isHandledGlobally(error)) {
    return { fields: {}, message: '', refetchMember: false };
  }
  const apiError = studioError(error);
  if (apiError?.status_code === 409 && apiError.error === 'cast_look_name_taken') {
    return { fields: { name: m.studio_cast_look_name_taken() }, message: '', refetchMember: false };
  }
  if (apiError?.status_code === 409 && apiError.error === 'cast_limit_reached') {
    const detail = detailObject(error);
    if (detail.kind === 'looks') {
      return {
        fields: {},
        message: m.studio_cast_looks_limit({ count: String(STUDIO_LIMITS.castLooks) }),
        refetchMember: false,
      };
    }
  }
  if (apiError?.status_code === 422 && apiError.error === 'document_invalid') {
    const issues = validationIssues(error);
    const nameIssues = issues.filter((item) => item.path === 'name');
    const referenceIssues = issues.filter((item) => /^reference_ids(?:\[|$)/u.test(item.path));
    const unmappedIssues = issues.filter(
      (item) => item.path !== 'name' && !/^reference_ids(?:\[|$)/u.test(item.path),
    );
    const nameMessages = nameIssues.map(issueMessage);
    const unmappedMessages = unmappedIssues.map(issueMessage);
    const message = unmappedMessages.join(' ');
    return {
      fields: {
        ...(nameMessages.length ? { name: nameMessages.join(' ') } : {}),
        ...(referenceIssues.length ? { references: m.studio_cast_look_references_changed() } : {}),
      },
      message:
        message ||
        (nameMessages.length === 0 && referenceIssues.length === 0
          ? m.studio_cast_look_save_error()
          : ''),
      refetchMember: referenceIssues.length > 0,
    };
  }
  return { fields: {}, message: m.studio_cast_look_save_error(), refetchMember: false };
}

export function isCastLookNotFound(error: unknown): boolean {
  const apiError = studioError(error);
  return apiError?.status_code === 404 && apiError.error === 'cast_look_not_found';
}
