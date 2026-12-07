<script lang="ts">
  import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
  import Sheet from '$lib/components/shared/Sheet.svelte';
  import TagListInput from '$lib/components/shared/TagListInput.svelte';
  import MemoryPicker from './MemoryPicker.svelte';
  import { submitRunMutationOptions } from '$lib/queries/studioRuns';
  import { studioKeys } from '$lib/queries/studio';
  import { inputVersionQueryOptions, type VersionDetail } from '$lib/queries/studioVersions';
  import { ApiRequestError } from '$lib/api/errors';
  import {
    describedBy,
    issueId,
    issueMessage,
    validationIssues,
    type StudioValidationIssue,
  } from '$lib/studio/formErrors';
  import { studioTrackEdit } from '$lib/studio/paths';
  import { STUDIO_LIMITS } from '$lib/studio/limits';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { addToast } from '$lib/stores/toasts';
  import { ROUTES } from '$lib/utils/routes';
  import { isLanguageTag } from '$lib/studio/language';
  import {
    buildRunRequest,
    RunFormValidationError,
    studioRunPriceNote,
    type RunBuildContext,
    type RunKind,
    type RunRequest,
    type StudioRun,
  } from '$lib/studio/runs';
  import type { RunForms } from '$lib/studio/runForms.svelte';
  import * as m from '$paraglide/messages';

  let {
    kind = $bindable(),
    trackId,
    trackTitle,
    projectId,
    artistId,
    context,
    currentLyricsVersionId,
    knownVersions,
    forms,
    notice = '',
    onclose,
    onrevise,
    onsuccess,
  }: {
    kind: RunKind;
    trackId: string;
    trackTitle: string;
    projectId: string;
    artistId: string | null;
    context: RunBuildContext;
    currentLyricsVersionId: string | null;
    knownVersions: readonly VersionDetail[];
    forms: RunForms;
    notice?: string;
    onclose: () => void;
    onrevise: () => void;
    onsuccess: (run: StudioRun) => void;
  } = $props();

  const queryClient = useQueryClient();
  const session = componentSession();
  const planInput = createQuery(() =>
    inputVersionQueryOptions(context.planVersionId, knownVersions, kind === 'lyrics'),
  );
  const lyricsInput = createQuery(() =>
    inputVersionQueryOptions(context.lyricsVersionId, knownVersions, kind === 'revise_lyrics'),
  );
  function versionLabel(query: { data?: { version_number: number }; isError: boolean }): string {
    if (query.data) return String(query.data.version_number);
    return query.isError ? '?' : '…';
  }
  let planVersionLabel = $derived(versionLabel(planInput));
  let lyricsVersionLabel = $derived(versionLabel(lyricsInput));
  const submit = createMutation(() => submitRunMutationOptions(queryClient, trackId));
  let error = $state('');
  let formError = $state('');
  let formErrorField = $state('');
  let locked = $derived(forms.pending !== null);
  let formElement: HTMLFormElement | undefined;
  let rejection = $state<{
    kind: RunKind;
    issues: StudioValidationIssue[];
    invalidLyrics: boolean;
  } | null>(null);
  // A server's complaints are about the fields of the kind that was sent, not of another tab.
  let serverIssues = $derived(rejection?.kind === kind ? rejection.issues : []);
  let invalidLyrics = $derived(rejection?.kind === kind && rejection.invalidLyrics);

  type IssueField =
    'brief' | 'instruction' | 'language' | 'line_syllables' | 'avoid_words' | 'targets';

  const FIELDS_BY_KIND: Record<RunKind, readonly IssueField[]> = {
    plan: ['brief', 'language'],
    lyrics: ['brief', 'language', 'line_syllables', 'avoid_words'],
    revise_lyrics: ['instruction', 'line_syllables', 'avoid_words', 'targets'],
  };

  function issueFieldFor(path: string): IssueField | undefined {
    if (path === 'brief' || path === 'instruction' || path === 'language') return path;
    if (/^line_syllables(?:\.|$)/u.test(path)) return 'line_syllables';
    // Only an indexed word names a tag; a list-wide issue goes to the summary.
    if (/^avoid_words\[\d+\]/u.test(path)) return 'avoid_words';
    if (/^targets(?:[.[]|$)/u.test(path)) return 'targets';
    return undefined;
  }

  /** Sends each issue to the control it is about; whatever has no control stays in the summary. */
  function placeIssues(issues: StudioValidationIssue[]) {
    const fields: Partial<Record<IssueField, StudioValidationIssue[]>> = {};
    const memories: Array<{ index: number; message: string }> = [];
    const summary: StudioValidationIssue[] = [];
    for (const issue of issues) {
      const memory = issue.path.match(/^memory_ids(?:\[(\d+)\])?$/u);
      if (memory) {
        const index = memory[1] === undefined ? -1 : Number(memory[1]);
        // The picker can show a list-wide issue, or one on a pin it lists.
        if (index < 0 || (artistId && index < forms.form(kind).memoryIds.length)) {
          memories.push({ index, message: runIssueMessage(issue) });
          continue;
        }
      }
      const field = issueFieldFor(issue.path);
      if (field && FIELDS_BY_KIND[kind].includes(field)) (fields[field] ??= []).push(issue);
      else summary.push(issue);
    }
    return { fields, memories, summary };
  }

  let placedIssues = $derived(placeIssues(serverIssues));

  const issuesFor = (field: IssueField): StudioValidationIssue[] =>
    placedIssues.fields[field] ?? [];

  const isInvalid = (field: IssueField): 'true' | undefined =>
    issuesFor(field).length || formErrorField === field ? 'true' : undefined;

  function runIssueMessage(issue: StudioValidationIssue): string {
    if (issue.code === 'memories_over_budget') return m.studio_run_memories_over_budget();
    if (issue.code === 'no_artist') return m.studio_run_no_artist_memories();
    if (issue.code === 'plan_has_no_vocal_sections') return m.studio_run_plan_no_vocals();
    if (issue.code === 'targets_required') return m.studio_run_targets_required();
    if (issue.code === 'overlapping_targets') return m.studio_run_targets_overlap();
    if (issue.code === 'duplicate_target') return m.studio_run_targets_duplicate();
    if (issue.code === 'unknown_section' || issue.code === 'instrumental_section')
      return m.studio_run_targets_invalid();
    if (issue.code === 'line_out_of_range') return m.studio_run_target_line_invalid();
    if (issue.code === 'memory_not_found' || issue.code === 'memory_archived')
      return m.studio_run_memory_unavailable();
    if (issue.code === 'duplicate_memory') return m.studio_run_memory_duplicate();
    return issueMessage(issue);
  }

  function issueLabel(issue: StudioValidationIssue): string {
    if (issue.path === 'brief') return m.studio_run_brief_label();
    if (issue.path === 'instruction') return m.studio_run_instruction_label();
    if (issue.path === 'language') return m.studio_run_language_label();
    if (issue.path === 'line_syllables') return m.studio_run_syllable_range();
    if (/^avoid_words(?:\[|$)/u.test(issue.path)) return m.studio_run_avoid_words();
    if (/^memory_ids(?:\[|$)/u.test(issue.path)) return m.studio_run_memories();
    if (issue.path.startsWith('targets')) return m.studio_run_revise_targets();
    if (issue.path === 'plan_version_id')
      return m.studio_run_for_plan({ version: planVersionLabel });
    if (issue.path.startsWith('lyrics.')) return m.studio_run_lyrics_validity();
    return issue.path;
  }
  let lyricsOutOfDate = $derived(
    kind === 'revise_lyrics' &&
      context.lyricsVersionId !== null &&
      context.lyricsVersionId !== currentLyricsVersionId,
  );

  function resetMessages(): void {
    error = '';
    formError = '';
    formErrorField = '';
    rejection = null;
  }

  function clearError(editedKind: RunKind = kind): void {
    if (forms.pending) return;
    resetMessages();
    forms.invalidateRetry(editedKind);
    if (!submit.isPending) submit.reset();
  }

  function isMissingInputVersion(cause: unknown): boolean {
    return (
      cause instanceof ApiRequestError &&
      cause.status_code === 404 &&
      (cause.error === 'plan_version_not_found' || cause.error === 'lyrics_version_not_found')
    );
  }

  function handleError(cause: unknown): string {
    if (cause instanceof ApiRequestError) {
      if (cause.status_code === 402) return m.studio_run_not_enough_tokens();
      if (cause.status_code === 409 && cause.error === 'run_in_progress')
        return m.studio_run_already_active();
      if (cause.status_code === 409 && cause.error === 'run_limit_reached')
        return m.studio_run_limit_reached();
      if (cause.status_code === 429) return m.studio_run_rate_limited();
      if (cause.error === 'plan_required' || cause.error === 'lyrics_required')
        return m.studio_run_version_unavailable();
      if (isMissingInputVersion(cause)) return m.studio_run_version_unavailable();
      if (cause.status_code === 404 && cause.error === 'not_found')
        return m.studio_run_unavailable();
      if (cause.status_code === 409 && cause.error === 'idempotency_conflict')
        return m.studio_run_submit_error();
    }
    return m.studio_run_submit_error();
  }

  function showFormError(cause: RunFormValidationError): void {
    formErrorField = cause.field;
    formError =
      cause.field === 'language'
        ? m.studio_run_language_invalid()
        : cause.field === 'line_syllables'
          ? m.studio_run_syllables_invalid()
          : cause.field === 'avoid_words'
            ? m.studio_run_avoid_words_invalid()
            : cause.field === 'targets'
              ? m.studio_run_targets_required()
              : cause.field === 'plan_version_id'
                ? m.studio_run_version_unavailable()
                : m.studio_run_field_required();
  }

  async function submitRun(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (forms.pending) return;
    // The kind tabs lock once submission starts; keep all handling tied to the captured kind.
    const submittedKind = kind;
    resetMessages();
    const captured = session.capture();
    let body: RunRequest;
    try {
      if (
        submittedKind === 'plan' &&
        forms.plan.language.trim() &&
        !isLanguageTag(forms.plan.language.trim())
      )
        throw new RunFormValidationError('language');
      if (submittedKind === 'lyrics') {
        if (!forms.lyrics.language.trim() || !isLanguageTag(forms.lyrics.language.trim())) {
          throw new RunFormValidationError('language');
        }
      }
      // Build from the values and version IDs shown in this sheet before the first await.
      body = buildRunRequest(submittedKind, forms.form(submittedKind), context);
    } catch (cause) {
      if (cause instanceof RunFormValidationError) showFormError(cause);
      else error = handleError(cause);
      return;
    }

    const { draft } = forms.begin(submittedKind);
    try {
      // Keep focus on a live element when the fieldset disables the control that submitted.
      formElement?.focus();
      const snapshot = JSON.stringify(body);
      const previous = forms.retry(submittedKind, snapshot);
      const submission = {
        key: previous?.key ?? crypto.randomUUID(),
        snapshot,
        body: previous?.body ?? body,
      };
      forms.rememberFailure(submittedKind, submission);
      const run = await submit.mutateAsync({ key: submission.key, body: submission.body });
      forms.rememberAccepted(run.id, submission.body);
      forms.clearIfUnchanged(submittedKind, draft);
      if (!captured.active) {
        addToast({ type: 'success', message: m.studio_run_accepted_late() });
        return;
      }
      onsuccess(run);
      onclose();
    } catch (cause) {
      if (!captured.active) {
        const message = handleError(cause);
        if (message) addToast({ type: 'error', message });
        return;
      }
      if (cause instanceof RunFormValidationError) {
        showFormError(cause);
        return;
      }
      if (
        cause instanceof ApiRequestError &&
        cause.status_code === 422 &&
        cause.error === 'document_invalid'
      ) {
        const issues = validationIssues(cause);
        rejection = {
          kind: submittedKind,
          issues: issues.filter((issue) => !issue.path.startsWith('lyrics.')),
          invalidLyrics: issues.some((issue) => issue.path.startsWith('lyrics.')),
        };
        return;
      }
      if (
        cause instanceof ApiRequestError &&
        cause.status_code === 409 &&
        cause.error === 'run_in_progress'
      ) {
        void queryClient.invalidateQueries({ queryKey: studioKeys.runs(trackId) });
        onclose();
      }
      if (
        cause instanceof ApiRequestError &&
        cause.status_code === 404 &&
        cause.error === 'not_found'
      ) {
        void queryClient.invalidateQueries({ queryKey: studioKeys.runs(trackId) });
        onclose();
      }
      if (isMissingInputVersion(cause)) {
        void queryClient.invalidateQueries({ queryKey: studioKeys.track(trackId), exact: true });
        void queryClient.invalidateQueries({ queryKey: studioKeys.versions(trackId, 'plan') });
        void queryClient.invalidateQueries({ queryKey: studioKeys.versions(trackId, 'lyrics') });
      }
      error = handleError(cause);
    } finally {
      forms.settle();
    }
  }
</script>

{#snippet fieldErrors(controlId: string, issues: StudioValidationIssue[])}
  {#each issues as issue, index (index)}
    <p id={issueId(controlId, index)} role="alert" class="text-xs text-danger">
      {runIssueMessage(issue)}
    </p>
  {/each}
{/snippet}

<Sheet ariaLabel={m.studio_run_sheet_title()} {onclose} panelClass="max-w-2xl">
  <div class="flex items-start justify-between gap-3">
    <div>
      <h2 class="font-display text-xl font-semibold">{m.studio_run_sheet_title()}</h2>
      <p class="mt-1 text-sm text-text-muted">{m.studio_run_for_track({ title: trackTitle })}</p>
    </div>
    <button
      type="button"
      class="rounded-lg border border-border px-3 py-2 text-sm"
      onclick={onclose}>{m.common_cancel()}</button
    >
  </div>

  <div class="mt-5 grid grid-cols-3 gap-2" role="group" aria-label={m.studio_run_kind_label()}>
    <button
      type="button"
      class="rounded-xl border px-3 py-2 text-sm font-semibold disabled:opacity-40 {kind === 'plan'
        ? 'border-accent bg-accent/10 text-accent'
        : 'border-border'}"
      aria-pressed={kind === 'plan'}
      disabled={locked}
      onclick={() => (kind = 'plan')}>{m.studio_run_kind_plan()}</button
    >
    <button
      type="button"
      class="rounded-xl border px-3 py-2 text-sm font-semibold disabled:opacity-40 {kind ===
      'lyrics'
        ? 'border-accent bg-accent/10 text-accent'
        : 'border-border'}"
      aria-pressed={kind === 'lyrics'}
      disabled={locked || !context.planVersionId}
      title={!context.planVersionId ? m.studio_run_plan_required() : undefined}
      onclick={() => (kind = 'lyrics')}>{m.studio_run_kind_lyrics()}</button
    >
    <button
      type="button"
      class="rounded-xl border border-border px-3 py-2 text-sm font-semibold disabled:opacity-40"
      disabled={locked}
      onclick={onrevise}>{m.studio_run_kind_revise()}</button
    >
  </div>

  {#if lyricsOutOfDate}
    <p
      class="mt-4 rounded-lg bg-warning/10 p-3 text-sm text-warning"
      role="status"
      aria-busy={lyricsVersionLabel === '…'}
    >
      {m.studio_run_targets_version_changed({
        version: lyricsVersionLabel,
      })}
    </p>
  {/if}

  {#if notice}
    <p class="mt-4 rounded-lg bg-warning/10 p-3 text-sm text-warning" role="status">
      {notice}
    </p>
  {/if}

  <form
    bind:this={formElement}
    class="mt-5 space-y-4"
    aria-busy={locked}
    tabindex="-1"
    onsubmit={submitRun}
  >
    <fieldset disabled={locked} class="m-0 min-w-0 space-y-4 border-0 p-0">
      {#if kind === 'plan'}
        <div class="space-y-1">
          <label class="block space-y-1 text-sm font-medium" for="run-plan-brief">
            <span>{m.studio_run_brief_label()}</span>
            <textarea
              id="run-plan-brief"
              class="min-h-28 w-full rounded-xl border border-border bg-bg p-3 text-sm"
              maxlength="4000"
              required
              bind:value={forms.plan.brief}
              oninput={() => clearError('plan')}
              aria-invalid={isInvalid('brief')}
              aria-describedby={describedBy('run-plan-brief', issuesFor('brief'))}></textarea>
          </label>
          {@render fieldErrors('run-plan-brief', issuesFor('brief'))}
        </div>
        <div class="space-y-1">
          <label class="block space-y-1 text-sm" for="run-plan-language">
            <span
              >{m.studio_run_language_label()}
              <span class="text-text-muted">({m.common_optional()})</span></span
            >
            <input
              id="run-plan-language"
              class="w-full rounded-xl border border-border bg-bg px-3 py-2"
              maxlength="35"
              placeholder="en"
              bind:value={forms.plan.language}
              oninput={() => clearError('plan')}
              aria-invalid={isInvalid('language')}
              aria-describedby={describedBy('run-plan-language', issuesFor('language'))}
            />
          </label>
          {@render fieldErrors('run-plan-language', issuesFor('language'))}
        </div>
        <details class="rounded-lg border border-border p-3 text-sm">
          <summary class="cursor-pointer font-medium">{m.studio_run_privacy_summary()}</summary>
          <p class="mt-2 text-text-muted">{m.studio_run_privacy_plan()}</p>
        </details>
        <MemoryPicker
          {artistId}
          disabled={locked}
          bind:memoryIds={forms.plan.memoryIds}
          bind:autoFill={forms.plan.autoFill}
          issues={placedIssues.memories}
          onchange={clearError}
        />
      {:else if kind === 'lyrics'}
        <p class="rounded-lg bg-surface p-3 text-sm">
          <span aria-busy={planVersionLabel === '…'}
            >{m.studio_run_for_plan({ version: planVersionLabel })}</span
          >
        </p>
        <div class="space-y-1">
          <label class="block space-y-1 text-sm font-medium" for="run-lyrics-brief">
            <span
              >{m.studio_run_brief_label()}
              <span class="text-text-muted">({m.common_optional()})</span></span
            >
            <textarea
              id="run-lyrics-brief"
              class="min-h-24 w-full rounded-xl border border-border bg-bg p-3 text-sm"
              maxlength="4000"
              bind:value={forms.lyrics.brief}
              oninput={() => clearError('lyrics')}
              aria-invalid={isInvalid('brief')}
              aria-describedby={describedBy('run-lyrics-brief', issuesFor('brief'))}></textarea>
          </label>
          {@render fieldErrors('run-lyrics-brief', issuesFor('brief'))}
        </div>
        <div class="space-y-1">
          <label class="block space-y-1 text-sm" for="run-lyrics-language">
            <span>{m.studio_run_language_label()}</span>
            <input
              id="run-lyrics-language"
              class="w-full rounded-xl border border-border bg-bg px-3 py-2"
              maxlength="35"
              placeholder="en"
              bind:value={forms.lyrics.language}
              oninput={() => clearError('lyrics')}
              aria-invalid={isInvalid('language')}
              aria-describedby={describedBy('run-lyrics-language', issuesFor('language'))}
            />
          </label>
          {@render fieldErrors('run-lyrics-language', issuesFor('language'))}
        </div>
        <div class="space-y-1">
          <div class="grid grid-cols-2 gap-3">
            <label class="space-y-1 text-sm" for="run-lyrics-syllables-min"
              >{m.studio_run_syllable_min()}<input
                id="run-lyrics-syllables-min"
                type="number"
                aria-invalid={isInvalid('line_syllables')}
                aria-describedby={describedBy('run-lyrics-syllables', issuesFor('line_syllables'))}
                min="1"
                max="30"
                class="mt-1 w-full rounded-xl border border-border bg-bg px-3 py-2"
                bind:value={forms.lyrics.minSyllables}
                oninput={() => clearError('lyrics')}
              /></label
            >
            <label class="space-y-1 text-sm" for="run-lyrics-syllables-max"
              >{m.studio_run_syllable_max()}<input
                id="run-lyrics-syllables-max"
                type="number"
                aria-invalid={isInvalid('line_syllables')}
                aria-describedby={describedBy('run-lyrics-syllables', issuesFor('line_syllables'))}
                min="1"
                max="30"
                class="mt-1 w-full rounded-xl border border-border bg-bg px-3 py-2"
                bind:value={forms.lyrics.maxSyllables}
                oninput={() => clearError('lyrics')}
              /></label
            >
          </div>
          {@render fieldErrors('run-lyrics-syllables', issuesFor('line_syllables'))}
        </div>
        <TagListInput
          id="run-lyrics-avoid"
          label={m.studio_run_avoid_words()}
          bind:values={forms.lyrics.avoidWords}
          maxItems={STUDIO_LIMITS.avoidWords.items}
          maxLength={STUDIO_LIMITS.avoidWords.length}
          field="avoid_words"
          issues={issuesFor('avoid_words')}
          disabled={locked}
          onchange={() => clearError('lyrics')}
        />
        <details class="rounded-lg border border-border p-3 text-sm">
          <summary class="cursor-pointer font-medium">{m.studio_run_privacy_summary()}</summary>
          <p class="mt-2 text-text-muted">{m.studio_run_privacy_lyrics()}</p>
        </details>
        <MemoryPicker
          {artistId}
          disabled={locked}
          bind:memoryIds={forms.lyrics.memoryIds}
          bind:autoFill={forms.lyrics.autoFill}
          issues={placedIssues.memories}
          onchange={() => clearError('lyrics')}
        />
      {:else}
        <div class="space-y-1" role="group" aria-label={m.studio_run_revise_targets()}>
          <div
            class="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-surface p-3 text-sm"
          >
            <div>
              <p aria-busy={lyricsVersionLabel === '…'}>
                {m.studio_run_targets_version({
                  version: lyricsVersionLabel,
                })}
              </p>
              <p class="mt-1 text-text-muted">
                {m.studio_revise_selection_count({
                  sections: String(context.targets?.sections.length ?? 0),
                  lines: String(context.targets?.lines.length ?? 0),
                })}
              </p>
            </div>
            <button
              type="button"
              class="rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-40"
              disabled={locked}
              onclick={onrevise}
            >
              {m.studio_run_change_targets()}
            </button>
          </div>
          {@render fieldErrors('run-revise-targets', issuesFor('targets'))}
        </div>
        <div class="space-y-1">
          <label class="block space-y-1 text-sm font-medium" for="run-revise-instruction">
            <span>{m.studio_run_instruction_label()}</span>
            <textarea
              id="run-revise-instruction"
              class="min-h-28 w-full rounded-xl border border-border bg-bg p-3 text-sm"
              maxlength="1000"
              required
              bind:value={forms.revise_lyrics.instruction}
              oninput={() => clearError('revise_lyrics')}
              aria-invalid={isInvalid('instruction')}
              aria-describedby={describedBy('run-revise-instruction', issuesFor('instruction'))}
            ></textarea>
          </label>
          {@render fieldErrors('run-revise-instruction', issuesFor('instruction'))}
        </div>
        <div class="space-y-1">
          <div class="grid grid-cols-2 gap-3">
            <label class="space-y-1 text-sm" for="run-revise-syllables-min"
              >{m.studio_run_syllable_min()}<input
                id="run-revise-syllables-min"
                type="number"
                aria-invalid={isInvalid('line_syllables')}
                aria-describedby={describedBy('run-revise-syllables', issuesFor('line_syllables'))}
                min="1"
                max="30"
                class="mt-1 w-full rounded-xl border border-border bg-bg px-3 py-2"
                bind:value={forms.revise_lyrics.minSyllables}
                oninput={() => clearError('revise_lyrics')}
              /></label
            >
            <label class="space-y-1 text-sm" for="run-revise-syllables-max"
              >{m.studio_run_syllable_max()}<input
                id="run-revise-syllables-max"
                type="number"
                aria-invalid={isInvalid('line_syllables')}
                aria-describedby={describedBy('run-revise-syllables', issuesFor('line_syllables'))}
                min="1"
                max="30"
                class="mt-1 w-full rounded-xl border border-border bg-bg px-3 py-2"
                bind:value={forms.revise_lyrics.maxSyllables}
                oninput={() => clearError('revise_lyrics')}
              /></label
            >
          </div>
          {@render fieldErrors('run-revise-syllables', issuesFor('line_syllables'))}
        </div>
        <TagListInput
          id="run-revise-avoid"
          label={m.studio_run_avoid_words()}
          bind:values={forms.revise_lyrics.avoidWords}
          maxItems={STUDIO_LIMITS.avoidWords.items}
          maxLength={STUDIO_LIMITS.avoidWords.length}
          field="avoid_words"
          issues={issuesFor('avoid_words')}
          disabled={locked}
          onchange={() => clearError('revise_lyrics')}
        />
        <details class="rounded-lg border border-border p-3 text-sm">
          <summary class="cursor-pointer font-medium">{m.studio_run_privacy_summary()}</summary>
          <p class="mt-2 text-text-muted">{m.studio_run_privacy_revise()}</p>
        </details>
        <MemoryPicker
          {artistId}
          disabled={locked}
          bind:memoryIds={forms.revise_lyrics.memoryIds}
          bind:autoFill={forms.revise_lyrics.autoFill}
          issues={placedIssues.memories}
          onchange={() => clearError('revise_lyrics')}
        />
      {/if}
    </fieldset>

    {#if formError}<p role="alert" class="text-sm text-danger">{formError}</p>{/if}
    {#if placedIssues.summary.length}
      <ul role="alert" class="space-y-1 rounded-lg bg-danger/5 p-3 text-sm text-danger">
        {#each placedIssues.summary as issue, index (`${issue.path}-${index}`)}
          <li>
            <strong aria-busy={issue.path === 'plan_version_id' && planVersionLabel === '…'}
              >{issueLabel(issue)}:</strong
            >
            {runIssueMessage(issue)}
          </li>
        {/each}
      </ul>
    {/if}
    {#if invalidLyrics}
      <p role="alert" class="text-sm text-danger">
        {m.studio_run_lyrics_invalid_now()}
        <a class="ml-1 underline" href={studioTrackEdit(projectId, trackId)}
          >{m.studio_run_edit_lyrics()}</a
        >
      </p>
    {/if}
    {#if error}
      <p role="alert" class="text-sm text-danger">{error}</p>
      {#if error === m.studio_run_not_enough_tokens()}
        <a class="text-sm text-accent underline" href={ROUTES.billing}
          >{m.studio_run_go_to_billing()}</a
        >
      {/if}
    {/if}
    <div class="border-t border-border pt-4">
      <button
        type="submit"
        class="w-full rounded-xl bg-accent px-4 py-3 font-semibold text-bg disabled:opacity-50"
        disabled={locked}
        >{locked
          ? m.studio_run_submitting()
          : kind === 'plan'
            ? m.studio_run_submit_plan()
            : kind === 'lyrics'
              ? m.studio_run_submit_lyrics()
              : m.studio_run_submit_revise()}</button
      >
      <p class="mt-2 text-center text-xs text-text-muted">{studioRunPriceNote(kind)}</p>
    </div>
  </form>
</Sheet>
