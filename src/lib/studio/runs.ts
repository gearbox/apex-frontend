import type { components } from '$lib/api/types';
import { issueMessage } from '$lib/studio/formErrors';
import { STUDIO_LIMITS } from '$lib/studio/limits';
import * as m from '$paraglide/messages';
import { RUN_BRIEF_MAX } from '$lib/studio/chat/trackIdea';

// Storyboard and shot-prompt runs are supplied by the API but not created by this editor yet.
export type RunKind = Exclude<components['schemas']['StudioRunKind'], 'storyboard' | 'shot_prompt'>;
type RunStatus = components['schemas']['StudioRunStatus'];
type RunStage = components['schemas']['StudioRunStage'];
export type StudioRun = components['schemas']['RunOut'];
export type RunRequest =
  | components['schemas']['PlanRunRequest']
  | components['schemas']['LyricsRunRequest']
  | components['schemas']['ReviseLyricsRunRequest'];
export type RunTargets = {
  sections: string[];
  lines: Array<{ section_id: string; line: number }>;
};

export interface CommonRunForm {
  memoryIds: string[];
  autoFill: boolean;
}
export interface PlanRunForm extends CommonRunForm {
  brief: string;
  language: string;
}
export interface LyricsRunForm extends CommonRunForm {
  brief: string;
  language: string;
  minSyllables: string;
  maxSyllables: string;
  avoidWords: string[];
}
export interface ReviseRunForm extends CommonRunForm {
  instruction: string;
  minSyllables: string;
  maxSyllables: string;
  avoidWords: string[];
}

export interface RunFormValues {
  plan: PlanRunForm;
  lyrics: LyricsRunForm;
  revise_lyrics: ReviseRunForm;
}

export interface RunBuildContext {
  planVersionId: string | null;
  lyricsVersionId: string | null;
  targets?: RunTargets;
}

export function isActiveRun(run: Pick<StudioRun, 'status'> | undefined | null): boolean {
  return run?.status === 'queued' || run?.status === 'running';
}

export function isTerminalRun(status: RunStatus): boolean {
  return status === 'succeeded' || status === 'failed' || status === 'cancelled';
}

export function runKindLabel(kind: components['schemas']['StudioRunKind']): string {
  switch (kind) {
    case 'plan':
      return m.studio_run_kind_plan();
    case 'lyrics':
      return m.studio_run_kind_lyrics();
    case 'revise_lyrics':
      return m.studio_run_kind_revise();
    case 'storyboard':
      return m.studio_runs_title();
    case 'shot_prompt':
      return m.studio_runs_title();
  }
}

export function runStageLabel(stage: RunStage | null): string {
  switch (stage) {
    case 'context':
      return m.studio_run_stage_context();
    case 'drafting':
      return m.studio_run_stage_drafting();
    case 'validating':
      return m.studio_run_stage_validating();
    case 'revising':
      return m.studio_run_stage_revising();
    case 'saving':
      return m.studio_run_stage_saving();
    default:
      return m.studio_run_queued();
  }
}

/** OQ-1's interim price copy lives here so its eventual resolution changes one place. */
export function studioRunPriceNote(_kind: RunKind): string {
  return m.studio_run_price_note();
}

export function runFailureMessage(code: string | null): string {
  switch (code) {
    case 'llm_unavailable':
      return m.studio_run_failure_llm_unavailable();
    case 'llm_rejected':
      return m.studio_run_failure_llm_rejected();
    case 'llm_output_truncated':
      return m.studio_run_failure_output_truncated();
    case 'llm_output_invalid':
      return m.studio_run_failure_output_invalid();
    case 'content_policy_refused':
      return m.studio_run_failure_content_policy();
    case 'brief_unusable':
      return m.studio_run_failure_brief_unusable();
    case 'plan_invalid':
      return m.studio_run_failure_plan_invalid();
    case 'lyrics_invalid':
      return m.studio_run_failure_lyrics_invalid();
    case 'run_timeout':
      return m.studio_run_failure_timeout();
    case 'version_limit_reached':
      return m.studio_run_failure_version_limit();
    case 'internal_error':
      return m.studio_run_failure_internal();
    default:
      return m.studio_run_failure_default();
  }
}

function runWarningMessage(code: string, count: number | null): string {
  switch (code) {
    case 'syllable_range_missed':
      return m.studio_run_warning_syllables();
    case 'syllable_check_skipped':
      return m.studio_run_warning_syllable_check_skipped();
    case 'revision_incomplete':
      return m.studio_run_warning_revision_incomplete();
    case 'revision_unchanged':
      return m.studio_run_warning_revision_unchanged();
    case 'parent_version_replaced':
      return m.studio_run_warning_parent_replaced();
    case 'pinned_memory_unavailable':
      return m.studio_run_warning_pinned_memory({ count: String(count ?? 0) });
    case 'warnings_truncated':
      return m.studio_run_warning_truncated();
    default:
      return code;
  }
}

/** Maps warning paths in result-index space onto stable plan section ids. */
export function runWarningLineNotes(
  run: Pick<StudioRun, 'warnings'>,
  resultLyrics: components['schemas']['LyricsDocument'],
): Map<string, Map<number, string[]>> {
  const notes = new Map<string, Map<number, string[]>>();
  for (const warning of run.warnings) {
    const match = warning.path?.match(/^sections\[(\d+)\]\.lines\[(\d+)\](?:\..*)?$/u);
    if (!match) continue;
    const sectionIndex = Number(match[1]);
    const lineIndex = Number(match[2]);
    const sections = resultLyrics.sections as components['schemas']['LyricsSection'][];
    const sectionId = sections[sectionIndex]?.section_id;
    if (!sectionId) continue;
    const byLine = notes.get(sectionId) ?? new Map<number, string[]>();
    byLine.set(lineIndex, [
      ...(byLine.get(lineIndex) ?? []),
      runWarningMessage(warning.code, warning.count ?? null),
    ]);
    notes.set(sectionId, byLine);
  }
  return notes;
}

export function runGlobalWarnings(run: Pick<StudioRun, 'warnings'>): string[] {
  return run.warnings
    .filter(
      (warning) => !warning.path || !/^sections\[\d+\]\.lines\[\d+\](?:\..*)?$/u.test(warning.path),
    )
    .map((warning) => runWarningMessage(warning.code, warning.count ?? null));
}

/** Failed lyric issues are indexed against the input plan, whose ID is intentionally not in RunOut. */
export function runFailureIssues(run: Pick<StudioRun, 'error_detail'>): string[] {
  const detail = run.error_detail;
  const issues = detail && Array.isArray(detail.issues) ? detail.issues : [];
  return issues.flatMap((value) => {
    if (!value || typeof value !== 'object') return [];
    const issue = value as { path?: unknown; code?: unknown };
    if (typeof issue.path !== 'string' || typeof issue.code !== 'string') return [];
    const line = issue.path.match(/^sections\[(\d+)\]\.lines\[(\d+)\](?:\..*)?$/u);
    if (line) {
      return [
        m.studio_run_failure_issue_line({
          section: String(Number(line[1]) + 1),
          line: String(Number(line[2]) + 1),
          message: issueMessage({ path: issue.path, code: issue.code }),
        }),
      ];
    }
    const section = issue.path.match(/^sections\[(\d+)\]/u);
    return [
      section
        ? m.studio_run_failure_issue_section({
            section: String(Number(section[1]) + 1),
            message: issueMessage({ path: issue.path, code: issue.code }),
          })
        : issueMessage({ path: issue.path, code: issue.code }),
    ];
  });
}

function syllableRange(min: string, max: string): { min: number; max: number } | undefined {
  const minValue = String(min ?? '').trim();
  const maxValue = String(max ?? '').trim();
  if (!minValue && !maxValue) return undefined;
  const parsedMin = Number(minValue);
  const parsedMax = Number(maxValue);
  if (
    !Number.isInteger(parsedMin) ||
    !Number.isInteger(parsedMax) ||
    parsedMin < 1 ||
    parsedMax > 30 ||
    parsedMin > parsedMax
  ) {
    throw new RunFormValidationError('line_syllables');
  }
  return { min: parsedMin, max: parsedMax };
}

export class RunFormValidationError extends Error {
  constructor(readonly field: string) {
    super(`Invalid run form field: ${field}`);
    this.name = 'RunFormValidationError';
  }
}

function validateAvoidWords(words: string[]): string[] {
  const clean = words.map((word) => word.normalize('NFC').trim());
  if (
    clean.length > STUDIO_LIMITS.avoidWords.items ||
    clean.some(
      (word) =>
        !word ||
        Array.from(word).length > STUDIO_LIMITS.avoidWords.length ||
        word.includes('[') ||
        word.includes(']'),
    ) ||
    new Set(clean.map((word) => word.toLowerCase())).size !== clean.length
  ) {
    throw new RunFormValidationError('avoid_words');
  }
  return clean;
}

export function buildRunRequest(
  kind: RunKind,
  form: RunFormValues[RunKind],
  context: RunBuildContext,
): RunRequest {
  const common = { memory_ids: [...form.memoryIds], auto_fill: form.autoFill };
  if (kind === 'plan') {
    const planForm = form as PlanRunForm;
    if (!planForm.brief.trim() || Array.from(planForm.brief).length > RUN_BRIEF_MAX)
      throw new RunFormValidationError('brief');
    return {
      kind,
      brief: planForm.brief,
      ...(planForm.language.trim() ? { language: planForm.language.trim() } : {}),
      ...common,
    };
  }
  if (kind === 'lyrics') {
    const lyricsForm = form as LyricsRunForm;
    if (!context.planVersionId) throw new RunFormValidationError('plan_version_id');
    if (Array.from(lyricsForm.brief).length > RUN_BRIEF_MAX)
      throw new RunFormValidationError('brief');
    const lineSyllables = syllableRange(lyricsForm.minSyllables, lyricsForm.maxSyllables);
    return {
      kind,
      plan_version_id: context.planVersionId,
      ...(lyricsForm.language.trim() ? { language: lyricsForm.language.trim() } : {}),
      ...(lineSyllables ? { line_syllables: lineSyllables } : {}),
      ...(lyricsForm.brief.trim() ? { brief: lyricsForm.brief } : {}),
      avoid_words: validateAvoidWords(lyricsForm.avoidWords),
      ...common,
    };
  }
  const reviseForm = form as ReviseRunForm;
  if (!reviseForm.instruction.trim() || Array.from(reviseForm.instruction).length > 1000)
    throw new RunFormValidationError('instruction');
  if (!context.lyricsVersionId || !context.targets) throw new RunFormValidationError('targets');
  const lineSyllables = syllableRange(reviseForm.minSyllables, reviseForm.maxSyllables);
  if (!context.targets.sections.length && !context.targets.lines.length)
    throw new RunFormValidationError('targets');
  return {
    kind,
    instruction: reviseForm.instruction,
    lyrics_version_id: context.lyricsVersionId,
    targets: {
      sections: [...context.targets.sections],
      lines: context.targets.lines.map((target) => ({ ...target })),
    },
    ...(lineSyllables ? { line_syllables: lineSyllables } : {}),
    avoid_words: validateAvoidWords(reviseForm.avoidWords),
    ...common,
  };
}
