<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { Upload, Music2 } from '@lucide/svelte';
  import type { AddAudioFlow, AddAudioRequest } from '$lib/studio/addAudioFlow.svelte';
  import { ACCEPTED_AUDIO_EXTENSIONS, ACCEPTED_AUDIO_TYPES } from '$lib/utils/constants';
  import { audioFileProblem, audioUploadError } from '$lib/studio/audioUpload';
  import { AUDIO_LABEL_MAX, audioLabelIssue, normalizeAudioLabel } from '$lib/studio/audioLabel';
  import { issueMessage, trackAudioError, validationIssues } from '$lib/studio/formErrors';
  import { formatCountdown } from '$lib/utils/format';
  import * as m from '$paraglide/messages';

  let {
    flow,
    linkSnapshot,
    planVersionNumber,
    lyricsVersionNumber,
    defaultMakeCurrent,
    onsubmit,
    onretry,
  }: {
    flow: AddAudioFlow;
    linkSnapshot: { planVersionId: string; lyricsVersionId: string | null } | null;
    planVersionNumber: number | null;
    lyricsVersionNumber: number | null;
    defaultMakeCurrent: boolean;
    onsubmit: (request: AddAudioRequest) => Promise<void>;
    onretry: (overrides?: { label: string | null }) => Promise<void>;
  } = $props();

  const initialPendingRequest = untrack(() => flow.pendingRequest);
  const initialPendingLinkSnapshot = untrack(() => flow.pendingLinkSnapshot);
  let file = $state<File | null>(null);
  let label = $state(initialPendingRequest?.label ?? '');
  const capturedLinkSnapshot = untrack(() => linkSnapshot);
  const capturedLinkContext = untrack(() =>
    linkSnapshot
      ? {
          ...linkSnapshot,
          planVersionNumber,
          lyricsVersionNumber,
        }
      : null,
  );
  let linkChecked = $state(
    initialPendingRequest ? initialPendingRequest.link !== null : capturedLinkSnapshot !== null,
  );
  let makeCurrent = $state(
    initialPendingRequest ? initialPendingRequest.makeCurrent : untrack(() => defaultMakeCurrent),
  );
  let dragOver = $state(false);
  let now = $state(Date.now());
  let fileInput: HTMLInputElement;
  const accept = [...ACCEPTED_AUDIO_TYPES, ...ACCEPTED_AUDIO_EXTENSIONS].join(',');
  const fileProblem = $derived(file ? audioFileProblem(file) : null);
  const normalizedLabel = $derived(normalizeAudioLabel(label));
  const labelLength = $derived(Array.from(normalizedLabel ?? '').length);
  const clientLabelIssue = $derived(audioLabelIssue(label));
  const issues = $derived(flow.phase === 'attach_failed' ? validationIssues(flow.error) : []);
  const labelIssues = $derived(issues.filter((issue) => issue.path === 'label'));
  const showServerLabelIssues = $derived(
    labelIssues.length > 0 && normalizedLabel === flow.pendingRequest?.label,
  );
  const visibleLabelIssues = $derived(showServerLabelIssues ? labelIssues : []);
  const otherIssues = $derived(issues.filter((issue) => issue.path !== 'label'));
  const pendingRequest = $derived(flow.pendingRequest);
  const displayedLinkSnapshot = $derived(
    initialPendingRequest
      ? (flow.pendingLinkSnapshot ?? initialPendingLinkSnapshot)
      : (flow.pendingLinkSnapshot ?? capturedLinkContext),
  );
  const showLinkCheckbox = $derived(
    initialPendingRequest ? displayedLinkSnapshot !== null : capturedLinkSnapshot !== null,
  );
  const disabledInputs = $derived(flow.busy || flow.phase === 'attach_failed');
  const labelDisabled = $derived(
    flow.busy || (flow.phase === 'attach_failed' && labelIssues.length === 0),
  );
  const labelDescriptionIds = $derived(
    [
      'track-audio-label-count',
      ...(clientLabelIssue ? ['track-audio-label-client-issue'] : []),
      ...visibleLabelIssues.map((_, index) => `track-audio-label-issue-${index}`),
    ].join(' '),
  );
  const retryDisabled = $derived(
    showServerLabelIssues || (labelIssues.length > 0 && clientLabelIssue !== null),
  );
  const mappedError = $derived.by(() => {
    if (!flow.error) return '';
    if (flow.phase === 'attach_failed') return trackAudioError(flow.error);
    // AddAudioSheet resets every non-busy, non-retry flow on mount, so idle errors come from this form.
    if (flow.phase === 'idle') return audioUploadError(flow.error);
    return '';
  });
  const elapsed = $derived(
    flow.startedAt === null ? '00:00' : formatCountdown(now - flow.startedAt),
  );

  onMount(() => {
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(timer);
  });

  function chooseFile(next: File | undefined) {
    file = next ?? null;
    if (fileInput) fileInput.value = '';
  }

  function fileProblemText(problem: ReturnType<typeof audioFileProblem>): string {
    if (problem === 'too_large') return m.studio_audio_too_large();
    if (problem === 'not_audio') return m.studio_audio_not_audio();
    return '';
  }

  async function submit() {
    if (!file || fileProblem || clientLabelIssue || flow.busy) return;
    await onsubmit({
      file,
      label: normalizedLabel,
      link: linkChecked && capturedLinkSnapshot ? { ...capturedLinkSnapshot } : null,
      linkSnapshot: capturedLinkContext,
      makeCurrent,
    });
  }
</script>

<form
  class="space-y-4"
  onsubmit={(event) => {
    event.preventDefault();
    void submit();
  }}
>
  <div
    role="group"
    aria-label={m.studio_audio_choose_file()}
    class="rounded-xl border border-dashed {dragOver
      ? 'border-accent bg-accent/5'
      : 'border-border'} p-4 text-center"
    ondragover={(event) => {
      event.preventDefault();
      if (!disabledInputs) dragOver = true;
    }}
    ondragleave={() => (dragOver = false)}
    ondrop={(event) => {
      event.preventDefault();
      dragOver = false;
      if (!disabledInputs) chooseFile(event.dataTransfer?.files[0]);
    }}
  >
    <input
      bind:this={fileInput}
      id="track-audio-file"
      type="file"
      {accept}
      disabled={disabledInputs}
      class="sr-only"
      onchange={(event) => chooseFile((event.currentTarget as HTMLInputElement).files?.[0])}
    />
    <Music2 size={24} class="mx-auto mb-2 text-text-muted" aria-hidden="true" />
    <label for="track-audio-file" class="cursor-pointer text-sm font-semibold text-accent">
      {m.studio_audio_choose_file()}
    </label>
    <p class="mt-1 text-xs text-text-dim">{m.studio_audio_not_audio()}</p>
    {#if file}
      <div class="mt-3 flex items-center justify-center gap-2 text-xs text-text">
        <Upload size={14} aria-hidden="true" />
        <span class="max-w-[70%] truncate">{file.name}</span>
        <span class="shrink-0 text-text-muted">{(file.size / (1024 * 1024)).toFixed(1)} MiB</span>
      </div>
    {:else if pendingRequest}
      <div class="mt-3 flex items-center justify-center gap-2 text-xs text-text">
        <Upload size={14} aria-hidden="true" />
        <span class="max-w-[70%] truncate">{pendingRequest.fileName}</span>
      </div>
    {/if}
  </div>
  {#if fileProblem}
    <p role="alert" class="text-sm text-danger">{fileProblemText(fileProblem)}</p>
  {/if}

  <div>
    <label for="track-audio-label" class="mb-1 block text-xs font-medium text-text-muted">
      {m.studio_audio_label()}
    </label>
    <input
      id="track-audio-label"
      value={label}
      disabled={labelDisabled}
      aria-invalid={clientLabelIssue || showServerLabelIssues ? 'true' : undefined}
      aria-describedby={labelDescriptionIds}
      oninput={(event) => (label = (event.currentTarget as HTMLInputElement).value)}
      class="w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-text outline-none focus:border-accent disabled:opacity-50 max-md:text-base"
    />
    {#if clientLabelIssue}
      <p id="track-audio-label-client-issue" role="alert" class="mt-1 text-xs text-danger">
        {issueMessage(clientLabelIssue)}
      </p>
    {/if}
    {#each visibleLabelIssues as issue, index (index)}
      <p id={`track-audio-label-issue-${index}`} role="alert" class="mt-1 text-xs text-danger">
        {issueMessage(issue)}
      </p>
    {/each}
    {#if showServerLabelIssues}
      <p class="mt-1 text-xs text-text-muted">{m.studio_audio_edit_label_to_retry()}</p>
    {/if}
    <p id="track-audio-label-count" class="mt-1 text-right text-xs text-text-dim">
      {labelLength} / {AUDIO_LABEL_MAX}
    </p>
  </div>

  {#if showLinkCheckbox && displayedLinkSnapshot}
    <label class="flex items-start gap-2 text-sm text-text">
      <input
        type="checkbox"
        bind:checked={linkChecked}
        disabled={disabledInputs}
        class="mt-0.5 accent-accent"
      />
      <span>
        {#if displayedLinkSnapshot.lyricsVersionNumber !== null}
          {m.studio_audio_link_song({
            plan: String(displayedLinkSnapshot.planVersionNumber),
            lyrics: String(displayedLinkSnapshot.lyricsVersionNumber),
          })}
        {:else}
          {m.studio_audio_link_song_plan_only({
            plan: String(displayedLinkSnapshot.planVersionNumber),
          })}
        {/if}
      </span>
    </label>
  {/if}

  <label class="flex items-center gap-2 text-sm text-text">
    <input
      type="checkbox"
      bind:checked={makeCurrent}
      disabled={disabledInputs}
      class="accent-accent"
    />
    {m.studio_audio_make_current_on_add()}
  </label>

  {#if flow.busy}
    <div class="space-y-2 rounded-lg bg-surface p-3" role="status" aria-live="polite">
      <div
        class="h-1.5 overflow-hidden rounded-full bg-border"
        role="progressbar"
        aria-label={m.studio_audio_uploading()}
      >
        <div class="h-full w-1/3 animate-pulse rounded-full bg-accent"></div>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
        <span>
          {#if flow.phase === 'uploading'}
            {m.studio_audio_uploading()}
          {:else if flow.phase === 'attaching'}
            {m.studio_audio_attaching()}
          {:else}
            {m.studio_audio_setting_current()}
          {/if}
        </span>
        <span>{m.studio_audio_elapsed({ time: elapsed })}</span>
      </div>
      {#if flow.phase === 'uploading'}
        <button
          type="button"
          class="text-xs font-semibold text-text-muted underline"
          onclick={() => flow.cancel()}
        >
          {m.common_cancel()}
        </button>
      {/if}
    </div>
  {/if}

  {#if mappedError}
    <p role="alert" class="text-sm text-danger">{mappedError}</p>
  {/if}

  {#if flow.phase === 'attach_failed'}
    <p class="text-xs text-text-muted">{m.studio_audio_discard_note()}</p>
    {#if otherIssues.length}
      <ul class="space-y-1 text-xs text-danger">
        {#each otherIssues as issue, index (index)}
          <li id={`track-audio-other-issue-${index}`} role="alert">{issueMessage(issue)}</li>
        {/each}
      </ul>
    {/if}
    <div class="flex gap-2">
      <button
        type="button"
        disabled={retryDisabled}
        class="rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-bg disabled:cursor-not-allowed disabled:opacity-45"
        onclick={() =>
          void onretry(labelIssues.length > 0 ? { label: normalizedLabel } : undefined)}
      >
        {m.studio_audio_try_attach_again()}
      </button>
      <button
        type="button"
        class="rounded-lg border border-border px-3 py-2 text-sm"
        onclick={() => flow.reset()}
      >
        {m.studio_audio_discard()}
      </button>
    </div>
  {:else}
    <button
      type="submit"
      disabled={!file || fileProblem !== null || clientLabelIssue !== null || flow.busy}
      class="w-full rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-bg disabled:cursor-not-allowed disabled:opacity-45"
    >
      {m.studio_audio_add()}
    </button>
  {/if}
</form>
