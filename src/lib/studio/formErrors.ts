import { ApiRequestError } from '$lib/api/errors';
import { StudioProjectSetupError } from '$lib/queries/studioProjects';
import { STUDIO_LIMITS } from './limits';
import type { ArtworkIneligibleReason, ArtworkOwner } from './artwork';
import * as m from '$paraglide/messages';

export interface StudioValidationIssue {
  path: string;
  code: string;
}

export function issueId(controlId: string, index: number): string {
  return `${controlId}-issue-${index}`;
}

export function describedBy(
  controlId: string,
  issues: readonly unknown[],
  extraIds: string[] = [],
): string | undefined {
  const ids = [...issues.map((_, index) => issueId(controlId, index)), ...extraIds];
  return ids.length ? ids.join(' ') : undefined;
}

export function studioError(error: unknown): ApiRequestError | undefined {
  return error instanceof ApiRequestError ? error : undefined;
}

/** Errors another surface already explains, such as legal re-acceptance. */
export function isHandledGlobally(error: unknown): boolean {
  return studioError(error)?.status_code === 428;
}

export function memorySaveError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  const apiError = studioError(error);
  if (apiError?.status_code === 409 && apiError.error === 'memory_limit_reached') {
    return m.studio_memory_limit_reached();
  }
  if (apiError?.status_code === 422 && apiError.error === 'document_invalid') return '';
  return m.studio_memory_save_error();
}

export function artistCreateError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  const apiError = studioError(error);
  if (!apiError) return m.artists_create_error();
  if (apiError.error === 'artist_limit_reached') return m.artists_limit_reached();
  if (apiError.error === 'artist_name_conflict' || apiError.error === 'document_invalid') return '';
  return m.artists_create_error();
}

export function artistSaveError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  const apiError = studioError(error);
  if (!apiError) return m.artists_profile_save_error();
  if (apiError.error === 'artist_name_conflict' || apiError.error === 'document_invalid') return '';
  if (apiError.error === 'artist_limit_reached') return m.artists_limit_reached();
  return m.artists_profile_save_error();
}

export function artistDeleteError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  const apiError = studioError(error);
  if (!apiError) return m.artists_delete_error();
  if (apiError.error === 'artist_busy') return m.artists_delete_busy();
  if (apiError.error === 'artist_in_use') {
    const detail = apiError.detail as { project_count?: number } | null;
    return m.artists_in_use({ count: String(detail?.project_count ?? 0) });
  }
  return m.artists_delete_error();
}

export function memoryStatusError(error: unknown, next: 'active' | 'archived'): string {
  if (error == null || isHandledGlobally(error)) return '';
  const apiError = studioError(error);
  if (!apiError) return m.studio_memory_update_error();
  if (apiError.error === 'memory_limit_reached' && next === 'active') {
    return m.studio_restore_limit_reached();
  }
  return m.studio_memory_update_error();
}

export function memoryDeleteError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  return m.studio_memory_delete_error();
}

export function validationIssues(error: unknown): StudioValidationIssue[] {
  const detail = studioError(error)?.detail;
  if (!detail || typeof detail !== 'object' || !('issues' in detail)) return [];
  const issues = (detail as { issues?: unknown }).issues;
  if (!Array.isArray(issues)) return [];
  return issues.flatMap((issue: unknown) => {
    if (!issue || typeof issue !== 'object') return [];
    const { path, code } = issue as Record<string, unknown>;
    return typeof path === 'string' && typeof code === 'string' ? [{ path, code }] : [];
  });
}

export function fieldIssues(
  issues: StudioValidationIssue[],
  field: string,
): StudioValidationIssue[] {
  return issues.filter((issue) => issueField(issue) === field);
}

export function issueField(issue: StudioValidationIssue): string {
  return issue.path.split('[', 1)[0];
}

export function issueMessage(issue: StudioValidationIssue & { max?: number }): string {
  switch (issue.code) {
    case 'empty_after_normalization':
      return m.studio_issue_empty();
    case 'too_long_after_normalization':
      return m.studio_issue_too_long();
    case 'duplicate_tag':
      return m.studio_issue_duplicate_tag();
    case 'reserved_characters':
      return m.studio_issue_reserved_characters();
    case 'reserved_tempo_tag':
      return m.studio_issue_reserved_tempo_tag();
    case 'duplicate_section_id':
      return m.studio_issue_duplicate_section_id();
    case 'tag_conflict':
      return m.studio_issue_tag_conflict();
    case 'reserved_descriptor':
      return m.studio_issue_reserved_descriptor();
    case 'reserved_delivery_tag':
      return m.studio_issue_reserved_delivery_tag();
    case 'instrumental_plan_has_lines':
      return m.studio_issue_instrumental_plan_has_lines();
    case 'vocals_on_instrumental':
      return m.suno_options_instrumental_note();
    case 'invalid_suno_model':
      return m.suno_options_invalid_model();
    case 'suno_style_over_limit':
      return m.studio_issue_suno_style_over_limit();
    case 'suno_exclude_over_limit':
      return m.studio_issue_suno_exclude_over_limit();
    case 'suno_lyrics_over_limit':
      return m.studio_issue_suno_lyrics_over_limit();
    case 'total_duration_exceeded':
      return m.studio_issue_total_duration_exceeded();
    case 'unknown_section':
      return m.studio_issue_unknown_section();
    case 'duplicate_section':
      return m.studio_issue_duplicate_section();
    case 'instrumental_section_has_lines':
      return m.studio_issue_instrumental_section_has_lines();
    case 'syllable_range_inverted':
      return m.studio_issue_syllable_range_inverted();
    case 'lyrics_too_long':
      return m.studio_issue_lyrics_too_long();
    case 'requires_make_current':
      return m.studio_issue_requires_make_current();
    case 'too_many_items':
      return m.studio_import_too_many_items();
    case 'document_too_large':
      return m.studio_issue_document_too_large();
    case 'out_of_range':
      return m.studio_editor_issue_out_of_range();
    case 'language_required':
      return m.studio_editor_issue_language_required();
    case 'invalid_language':
      return m.studio_editor_issue_invalid_language();
    case 'line_too_long':
      return m.studio_editor_issue_line_too_long();
    case 'too_many_lines':
      return m.studio_editor_issue_too_many_lines();
    case 'looks_like_header':
      return m.studio_editor_issue_header();
    case 'delivery_without_line':
      return m.studio_editor_issue_delivery_without_line();
    case 'delivery_twice':
      return m.studio_editor_issue_delivery_twice();
    case 'empty_delivery':
      return m.studio_editor_issue_empty_delivery();
    case 'delivery_too_many':
      return m.studio_editor_issue_delivery_too_many();
    case 'delivery_too_long':
      return m.studio_editor_issue_delivery_too_long({
        max: String(issue.max ?? STUDIO_LIMITS.lineDelivery.length),
      });
    case 'unsupported_inline_tag':
      return m.studio_issue_unsupported_inline_tag();
    default:
      return m.studio_issue_unknown({ code: issue.code });
  }
}

interface ArtworkErrorResult {
  message: string;
  reason?: ArtworkIneligibleReason;
  canCrop: boolean;
  close: boolean;
}

export function detailObject(error: unknown): Record<string, unknown> {
  const detail = studioError(error)?.detail;
  return typeof detail === 'object' && detail !== null ? (detail as Record<string, unknown>) : {};
}

/** Map server artwork eligibility and ownership failures to actionable sheet copy. */
export function artworkError(error: unknown, owner: ArtworkOwner): ArtworkErrorResult {
  const apiError = studioError(error);
  if (!apiError) return { message: m.studio_artwork_save_error(), canCrop: false, close: false };
  if (apiError.error === 'artwork_not_eligible') {
    const reason = detailObject(error).reason;
    if (reason === 'format_not_accepted' || reason === 'not_square') {
      return {
        message:
          reason === 'format_not_accepted'
            ? m.studio_artwork_crop_format()
            : m.studio_artwork_crop_square(),
        reason,
        canCrop: true,
        close: false,
      };
    }
    if (reason === 'too_small')
      return { message: m.studio_artwork_too_small(), reason, canCrop: false, close: false };
    if (reason === 'dimensions_unknown')
      return {
        message: m.studio_artwork_dimensions_unknown(),
        reason,
        canCrop: false,
        close: false,
      };
    return { message: m.studio_artwork_library_ineligible(), canCrop: false, close: false };
  }
  if (apiError.error === 'asset_not_found')
    return { message: m.studio_artwork_asset_missing(), canCrop: false, close: false };
  if (apiError.error === 'asset_not_eligible') {
    const reason = detailObject(error).reason;
    const message =
      reason === 'derivative'
        ? m.studio_artwork_library_derivative()
        : reason === 'media_kind_not_accepted'
          ? m.studio_artwork_library_media_kind()
          : reason === 'job_not_available'
            ? m.studio_artwork_library_job_unavailable()
            : m.studio_artwork_library_ineligible();
    return { message, canCrop: false, close: false };
  }
  if (apiError.error === 'not_found') {
    return {
      message: owner.kind === 'track' ? m.studio_track_not_found() : m.studio_not_found(),
      canCrop: false,
      close: true,
    };
  }
  return { message: m.studio_artwork_save_error(), canCrop: false, close: false };
}

interface ReleaseTextApiIssues {
  caption: StudioValidationIssue[];
  story: StudioValidationIssue[];
  form: string;
}

/** Route server-side release kit validation to its field while preserving unrecognized issues. */
export function releaseTextApiIssues(error: unknown): ReleaseTextApiIssues {
  if (error == null || isHandledGlobally(error)) return { caption: [], story: [], form: '' };
  const issues = validationIssues(error);
  if (studioError(error)?.error !== 'document_invalid' || issues.length === 0) {
    return {
      caption: [],
      story: [],
      form:
        studioError(error)?.error === 'not_found'
          ? m.studio_track_not_found()
          : m.studio_save_error(),
    };
  }
  const caption = issues.filter((issue) => issueField(issue) === 'caption');
  const story = issues.filter((issue) => issueField(issue) === 'story');
  const other = issues.filter((issue) => !['caption', 'story'].includes(issueField(issue)));
  return {
    caption,
    story,
    form: other.length ? other.map(issueMessage).join(' ') : '',
  };
}

export function projectCreateError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  if (error instanceof StudioProjectSetupError) return m.studio_setup_error();
  if (
    studioError(error)?.error === 'project_name_conflict' ||
    studioError(error)?.error === 'document_invalid'
  )
    return '';
  return m.studio_save_error();
}
export function projectSaveError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  if (studioError(error)?.error === 'artist_not_found') return m.studio_artist_missing();
  if (
    studioError(error)?.error === 'document_invalid' ||
    studioError(error)?.error === 'project_name_conflict'
  )
    return '';
  return m.studio_save_error();
}
export function projectDisableError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  return studioError(error)?.error === 'project_has_tracks'
    ? m.studio_remove_tracks()
    : m.studio_save_error();
}
export function trackCreateError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  if (studioError(error)?.error === 'document_invalid') return '';
  return studioError(error)?.error === 'track_limit_reached'
    ? m.studio_track_limit()
    : m.studio_save_error();
}
export function trackSaveError(error: unknown): string {
  if (error == null || isHandledGlobally(error) || studioError(error)?.error === 'document_invalid')
    return '';
  return m.studio_save_error();
}
export function trackDeleteError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  switch (studioError(error)?.error) {
    case 'run_in_progress':
      return m.studio_track_busy();
    case 'suno_generation_in_progress':
      return m.studio_track_suno_active_delete();
    default:
      return m.studio_save_error();
  }
}
export function trackReorderError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  return studioError(error)?.error === 'track_order_mismatch'
    ? m.studio_order_changed()
    : m.studio_save_error();
}

function errorCode(error: unknown): string {
  return studioError(error)?.error ?? 'network';
}

function errorCount(error: unknown): string {
  const detail = studioError(error)?.detail;
  if (!detail || typeof detail !== 'object' || !('count' in detail)) return '0';
  const count = (detail as { count?: unknown }).count;
  return String(typeof count === 'number' && Number.isFinite(count) ? count : 0);
}

/** Explain why a plan or lyrics version cannot be deleted. */
export function versionDeleteError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  switch (errorCode(error)) {
    case 'version_is_current':
      return m.studio_history_version_current_error();
    case 'version_has_children':
      return m.studio_history_children_error({ count: errorCount(error) });
    case 'version_is_lyrics_base':
      return m.studio_history_lyrics_base_error({ count: errorCount(error) });
    case 'version_has_audio':
      return m.studio_history_audio_error({ count: errorCount(error) });
    case 'version_in_use_by_run':
      return m.studio_history_run_error();
    case 'network':
      return m.studio_history_delete_error();
    default:
      return m.studio_versions_unknown_error({ code: errorCode(error) });
  }
}

/** Explain a rejected request to change the current plan and lyrics pair. */
export function setCurrentError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  switch (errorCode(error)) {
    case 'plan_required':
      return m.studio_history_plan_required();
    case 'lyrics_incompatible_with_plan':
      return m.studio_history_lyrics_incompatible();
    case 'not_found':
    case 'plan_version_not_found':
      return m.studio_history_not_found();
    case 'network':
      return m.studio_history_set_current_error();
    default:
      return m.studio_versions_unknown_error({ code: errorCode(error) });
  }
}

/** Map track-audio mutation failures to actionable copy while leaving global/form errors alone. */
export function trackAudioError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  const code = errorCode(error);
  switch (code) {
    case 'audio_version_limit_reached':
      return m.studio_audio_limit();
    case 'audio_version_is_current':
      return m.studio_audio_delete_current();
    case 'audio_version_is_released':
      return m.studio_track_release_audio_is_linked();
    case 'audio_version_not_found':
    case 'not_found':
      return m.studio_audio_not_found();
    case 'audio_has_timelines':
      return m.studio_audio_links_frozen();
    case 'version_kind_mismatch':
    case 'version_not_found':
    case 'plan_required':
    case 'lyrics_incompatible_with_plan':
      return m.studio_audio_link_error();
    case 'asset_not_eligible':
      return m.studio_audio_not_eligible();
    case 'asset_not_found':
      return m.studio_audio_asset_missing();
    case 'document_invalid':
      return '';
    case 'network':
      return m.studio_save_error();
    default:
      return m.studio_versions_unknown_error({ code });
  }
}

/** Map timeline version reads and writes to the action the user needs to take. */
export function timelineError(error: unknown, fallback = m.studio_timeline_action_error()): string {
  if (error == null || isHandledGlobally(error)) return '';
  switch (errorCode(error)) {
    case 'timeline_is_current':
      return m.studio_timeline_delete_current_hint();
    case 'timeline_has_children':
      return m.studio_timeline_delete_children_hint();
    case 'timeline_not_found':
      return m.studio_timeline_missing();
    case 'audio_version_not_found':
      return m.studio_timeline_audio_deleted();
    case 'timeline_limit_reached':
      return m.studio_timeline_save_limit();
    case 'audio_has_no_plan':
      return m.studio_timeline_links_changed();
    case 'document_invalid':
      return m.studio_timeline_save_invalid();
    case 'network':
      return fallback;
    default:
      return fallback;
  }
}

export type ReleaseErrorField =
  'url' | 'label' | 'released_on' | 'audio_version_id' | 'note' | 'destination';

/** Map release API failures to a specific control or a form-level message. */
export function releaseError(error: unknown): { field?: ReleaseErrorField; message: string } {
  if (error == null || isHandledGlobally(error)) return { message: '' };
  const apiError = studioError(error);
  if (!apiError) return { message: m.studio_track_release_save_error() };
  switch (apiError.error) {
    case 'release_url_invalid':
      return { field: 'url', message: m.studio_track_release_url_invalid() };
    case 'release_already_exists':
      return { field: 'url', message: m.studio_track_release_duplicate_url() };
    case 'audio_version_not_on_track':
      return { field: 'audio_version_id', message: m.studio_track_release_audio_not_on_track() };
    case 'release_invalid': {
      const detail = apiError.detail;
      const field =
        detail && typeof detail === 'object' && 'field' in detail
          ? (detail as { field?: unknown }).field
          : undefined;
      return {
        ...(isReleaseErrorField(field) ? { field } : {}),
        message: m.studio_track_release_invalid_field(),
      };
    }
    case 'document_invalid': {
      const issue = validationIssues(error)[0];
      const field = issue ? issueField(issue) : undefined;
      return {
        ...(isReleaseErrorField(field) ? { field } : {}),
        message: m.studio_track_release_invalid_field(),
      };
    }
    case 'release_limit_reached':
      return { message: m.studio_track_release_limit_reached() };
    case 'release_not_found':
    case 'not_found':
      return { message: m.studio_track_release_not_found() };
    default:
      return { message: m.studio_track_release_save_error() };
  }
}

function isReleaseErrorField(value: unknown): value is ReleaseErrorField {
  return (
    value === 'url' ||
    value === 'label' ||
    value === 'released_on' ||
    value === 'audio_version_id' ||
    value === 'note' ||
    value === 'destination'
  );
}

/** Keep validation issues visible when an audio action is reported outside a field form. */
export function audioActionError(error: unknown): string {
  const issues = validationIssues(error);
  if (issues.length) return issueMessage(issues[0]);
  return trackAudioError(error);
}

/** Map deterministic Suno import failures while leaving document issues available to the page. */
export function importError(error: unknown): string {
  if (error == null || isHandledGlobally(error)) return '';
  const code = errorCode(error);
  if (code === 'document_invalid') {
    return validationIssues(error).map(issueMessage).join(' ');
  }
  if (code === 'import_invalid') {
    const issues = validationIssues(error);
    for (const issue of issues) {
      if (issue.code === 'language_required') return m.studio_import_language_required();
      if (issue.code === 'instrumental_with_lyric_lines')
        return m.studio_import_instrumental_lines();
      if (issue.code === 'reserved_tempo_tag') return m.studio_import_reserved_tempo();
      if (issue.code === 'too_many_items') return m.studio_import_too_many_items();
    }
    return issues.length ? issues.map(issueMessage).join(' ') : m.studio_import_invalid();
  }
  switch (code) {
    case 'language_required':
      return m.studio_import_language_required();
    case 'instrumental_with_lyric_lines':
      return m.studio_import_instrumental_lines();
    case 'reserved_tempo_tag':
      return m.studio_import_reserved_tempo();
    case 'version_limit_reached':
      return m.studio_import_version_limit();
    case 'too_many_items':
      return m.studio_import_too_many_items();
    case 'network':
      return m.studio_import_copy_error();
    default:
      return m.studio_import_error_code({ code });
  }
}

/** Localized meanings for the stable export warnings from the Studio contract. */
export function exportWarningMessage(code: string): string {
  switch (code) {
    case 'local_avoid_not_exportable':
      return m.studio_export_local_avoid();
    case 'section_duration_not_exportable':
      return m.studio_export_duration();
    case 'lyrics_above_recommended_length':
      return m.studio_export_long_lyrics();
    case 'style_exclude_overlap':
      return m.studio_export_overlap();
    default:
      return m.studio_export_warning_unknown({ code });
  }
}

/** Localized meanings for the stable import warnings from the Studio contract. */
export function importWarningMessage(code: string): string {
  switch (code) {
    case 'no_section_headers':
      return m.studio_import_warning_no_headers();
    case 'text_before_first_header':
      return m.studio_import_warning_before_header();
    case 'dangling_delivery':
      return m.studio_import_warning_dangling_delivery();
    case 'section_header_as_descriptors':
      return m.studio_import_warning_header_as_descriptors();
    case 'unknown_section_name':
      return m.studio_import_warning_unknown_section();
    case 'duplicate_descriptor':
      return m.studio_import_warning_duplicate_descriptor();
    case 'no_lyric_lines':
      return m.studio_import_warning_no_lines();
    case 'duplicate_style_item':
      return m.studio_import_warning_duplicate_style();
    case 'duplicate_tempo':
      return m.studio_import_warning_duplicate_tempo();
    default:
      return m.studio_import_warning_unknown({ code });
  }
}
