<script lang="ts">
  import { createMutation, useQueryClient } from '@tanstack/svelte-query';
  import Sheet from '$lib/components/shared/Sheet.svelte';
  import SheetActions from '$lib/components/shared/SheetActions.svelte';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import { patchTrackTextsMutationOptions } from '$lib/queries/studioReleaseKit';
  import { normalizeBlock, normalizeText } from '$lib/studio/normalize';
  import { releaseTextIssues, releaseTextPatch } from '$lib/studio/releaseText';
  import { STUDIO_LIMITS } from '$lib/studio/limits';
  import { codePointLength } from '$lib/studio/text';
  import { describedBy, issueId, issueMessage, releaseTextApiIssues } from '$lib/studio/formErrors';
  import { guardUnsavedChanges, type ResumeNavigation } from '$lib/utils/unsavedChangesGuard';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { setAppDirty } from '$lib/services/appDirty';
  import { addToast } from '$lib/stores/toasts';
  import * as m from '$paraglide/messages';

  let {
    projectId,
    trackId,
    caption: initialCaption,
    story: initialStory,
    onclose,
  }: {
    projectId: string;
    trackId: string;
    caption: string | null;
    story: string | null;
    onclose: () => void;
  } = $props();

  const qc = useQueryClient();
  const patch = createMutation(() => patchTrackTextsMutationOptions(qc, projectId));
  const session = componentSession();
  let caption = $state('');
  let story = $state('');
  let baseline = $state<{ caption: string | null; story: string | null }>({
    caption: null,
    story: null,
  });
  let initialized = false;
  let discardOpen = $state(false);
  let pendingLeave: ResumeNavigation | null = null;
  let dirty = $derived(
    Boolean(releaseTextPatch(baseline, { caption, story }).caption !== undefined) ||
      releaseTextPatch(baseline, { caption, story }).story !== undefined,
  );
  let localIssues = $derived(releaseTextIssues({ caption, story }));
  let apiIssues = $derived(releaseTextApiIssues(patch.error));
  let captionIssues = $derived([
    ...localIssues.filter((issue) => issue.field === 'caption'),
    ...apiIssues.caption,
  ]);
  let storyIssues = $derived([
    ...localIssues.filter((issue) => issue.field === 'story'),
    ...apiIssues.story,
  ]);
  let invalid = $derived(
    localIssues.length > 0 || captionIssues.length > 0 || storyIssues.length > 0,
  );
  let patchBody = $derived(releaseTextPatch(baseline, { caption, story }));

  $effect(() => {
    if (initialized) return;
    caption = initialCaption ?? '';
    story = initialStory ?? '';
    baseline = { caption: initialCaption, story: initialStory };
    initialized = true;
  });

  $effect(() => {
    const release = setAppDirty('release-text-sheet', dirty);
    return release;
  });

  guardUnsavedChanges({
    isDirty: () => dirty,
    onBlocked: (resume) => {
      pendingLeave = resume;
      discardOpen = true;
    },
  });

  function requestClose(): void {
    if (patch.isPending) return;
    if (dirty) discardOpen = true;
    else onclose();
  }

  function confirmDiscard(): void {
    discardOpen = false;
    if (pendingLeave) {
      const resume = pendingLeave;
      pendingLeave = null;
      resume();
      return;
    }
    onclose();
  }

  async function save(): Promise<void> {
    const submittedTrackId = trackId;
    const snapshot = {
      caption: normalizeText(caption) || null,
      story: normalizeBlock(story),
    };
    const body = releaseTextPatch(baseline, { caption, story });
    if (invalid || Object.keys(body).length === 0 || patch.isPending) return;
    const captured = session.capture();
    try {
      await patch.mutateAsync({ trackId: submittedTrackId, patch: body });
      if (!captured.active) {
        addToast({ type: 'success', message: m.studio_release_saved_toast() });
        return;
      }
      baseline = snapshot;
      if (
        normalizeText(caption) === (snapshot.caption ?? '') &&
        normalizeBlock(story) === snapshot.story
      )
        onclose();
    } catch {
      // The mapped server fields below explain the failure next to their controls.
    }
  }

  function handleInput(): void {
    if (!patch.isPending) patch.reset();
  }

  function localIssueMessage(code: string): string {
    return code === 'invalid_character'
      ? m.studio_release_invalid_character()
      : m.studio_issue_too_long();
  }
</script>

<Sheet ariaLabel={m.studio_release_texts_title()} onclose={requestClose}>
  <div class="space-y-5">
    <div class="flex items-center justify-between gap-3">
      <h2 class="font-display text-xl font-semibold">{m.studio_release_texts_title()}</h2>
      <button
        class="min-h-11 min-w-11 rounded-lg border border-border text-xl"
        type="button"
        aria-label={m.common_close()}
        onclick={requestClose}>×</button
      >
    </div>
    <div class="space-y-2">
      <label class="font-medium" for="release-caption">{m.studio_release_caption()}</label>
      <input
        id="release-caption"
        class="min-h-11 w-full rounded-lg border border-border bg-surface px-3 py-2"
        bind:value={caption}
        maxlength="1000"
        aria-invalid={captionIssues.length > 0}
        aria-describedby={describedBy('release-caption', captionIssues, ['release-caption-count'])}
        oninput={handleInput}
      />
      <span id="release-caption-count" class="block text-sm text-text-muted">
        {m.studio_release_caption_count({
          count: String(codePointLength(normalizeText(caption))),
          max: String(STUDIO_LIMITS.trackCaption),
        })}
      </span>
    </div>
    {#each captionIssues as issue, index (index)}<p
        id={issueId('release-caption', index)}
        class="text-sm text-danger"
        role="alert"
      >
        {'code' in issue ? localIssueMessage(issue.code) : issueMessage(issue)}
      </p>{/each}
    <div class="space-y-2">
      <label class="font-medium" for="release-story">{m.studio_release_story()}</label>
      <textarea
        id="release-story"
        class="w-full rounded-lg border border-border bg-surface p-3"
        rows="8"
        bind:value={story}
        aria-invalid={storyIssues.length > 0}
        aria-describedby={describedBy('release-story', storyIssues, ['release-story-count'])}
        oninput={handleInput}></textarea>
      <span id="release-story-count" class="block text-sm text-text-muted">
        {m.studio_release_story_count({
          count: String(codePointLength(normalizeBlock(story) ?? '')),
          max: String(STUDIO_LIMITS.trackStory),
        })}
      </span>
    </div>
    {#each storyIssues as issue, index (index)}<p
        id={issueId('release-story', index)}
        class="text-sm text-danger"
        role="alert"
      >
        {'code' in issue ? localIssueMessage(issue.code) : issueMessage(issue)}
      </p>{/each}
    {#if apiIssues.form}<p role="alert" class="text-sm text-danger">{apiIssues.form}</p>{/if}
    <SheetActions
      primaryLabel={m.studio_save()}
      pending={patch.isPending}
      primaryDisabled={patch.isPending || invalid || Object.keys(patchBody).length === 0}
      oncancel={requestClose}
      onprimary={() => void save()}
    />
  </div>
</Sheet>

{#if discardOpen}<ConfirmDialog
    title={m.studio_release_text_discard_title()}
    message={m.studio_release_text_discard_message()}
    confirmLabel={m.studio_release_text_discard_confirm()}
    cancelLabel={m.common_cancel()}
    tone="danger"
    isPending={patch.isPending}
    onconfirm={confirmDiscard}
    oncancel={() => {
      discardOpen = false;
      pendingLeave = null;
    }}
  />{/if}
