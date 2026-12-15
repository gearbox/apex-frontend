<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import { createMutation, useQueryClient } from '@tanstack/svelte-query';
  import type { components } from '$lib/api/types';
  import Sheet from '$lib/components/shared/Sheet.svelte';
  import SheetActions from '$lib/components/shared/SheetActions.svelte';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import {
    createReleaseMutationOptions,
    patchReleaseMutationOptions,
    releaseCreateBody,
    type TrackRelease,
  } from '$lib/queries/studioReleases';
  import { addToast } from '$lib/stores/toasts';
  import { locale } from '$lib/stores/locale';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { guardUnsavedChanges, type ResumeNavigation } from '$lib/utils/unsavedChangesGuard';
  import { setAppDirty } from '$lib/services/appDirty';
  import { codePointLength } from '$lib/studio/text';
  import { STUDIO_LIMITS } from '$lib/studio/limits';
  import { todayLocalIsoDate } from '$lib/studio/memoryDraft';
  import {
    DESTINATIONS,
    destinationLabel,
    formatReleaseDate,
    releasePatchFromDiff,
    validateReleaseForm,
    type FieldIssues,
    type ReleaseField,
    type ReleaseForm,
  } from '$lib/studio/releases';
  import { releaseError, studioError, type ReleaseErrorField } from '$lib/studio/formErrors';
  import { studioKeys } from '$lib/queries/studio';
  import * as m from '$paraglide/messages';

  type TrackDetail = components['schemas']['TrackDetail'];
  type TrackAudio = components['schemas']['TrackAudioOut'];

  let {
    trackId,
    track,
    audioVersions,
    release = null,
    onclose,
  }: {
    trackId: string;
    track: TrackDetail;
    audioVersions: TrackAudio[];
    release?: TrackRelease | null;
    onclose: () => void;
  } = $props();

  function formFromRelease(value: TrackRelease): ReleaseForm {
    return {
      destination: value.destination,
      label: value.label ?? '',
      url: value.url ?? '',
      released_on: value.released_on ?? '',
      audio_version_id: value.audio?.id ?? '',
      note: value.note ?? '',
    };
  }

  const openedForm = untrack(() =>
    release
      ? formFromRelease(release)
      : {
          destination: 'soundcloud' as const,
          label: '',
          url: '',
          released_on: '',
          audio_version_id: track.current_audio?.id ?? '',
          note: '',
        },
  );
  const openedReleaseId = untrack(() => release?.id ?? null);
  const openedTrackId = untrack(() => trackId);
  let form = $state<ReleaseForm>({ ...openedForm });
  let attempted = $state(false);
  let touched = new SvelteSet<ReleaseField>();
  let serverIssues = $state<Partial<Record<ReleaseErrorField, string>>>({});
  let formError = $state('');
  let discardOpen = $state(false);
  let pendingLeave = $state<ResumeNavigation | null>(null);
  const qc = useQueryClient();
  const createRelease = createMutation(() => createReleaseMutationOptions(qc, openedTrackId));
  const patchMutation = createMutation(() => patchReleaseMutationOptions(qc, openedTrackId));
  const pageSession = componentSession();
  const idPrefix = $props.id();
  const titleId = `${idPrefix}-title`;
  const snapshot = openedForm;
  let dirty = $derived(JSON.stringify(form) !== JSON.stringify(snapshot));
  let saving = $derived(createRelease.isPending || patchMutation.isPending);
  let clientIssues = $derived(validateReleaseForm(form, todayLocalIsoDate()));
  let changedPatch = $derived(releasePatchFromDiff(snapshot, form));
  let hasPatchChanges = $derived(Object.keys(changedPatch).length > 0);
  let destination = $derived(
    DESTINATIONS.find((item) => item.value === form.destination) ?? DESTINATIONS[0]!,
  );
  let versions = $derived.by(() => {
    const available = [
      ...audioVersions,
      ...(track.current_audio ? [track.current_audio] : []),
      ...(release?.audio ? [release.audio] : []),
    ];
    return available
      .filter((audio, index) => available.findIndex((item) => item.id === audio.id) === index)
      .sort((a, b) => b.version_number - a.version_number);
  });

  guardUnsavedChanges({
    isDirty: () => dirty,
    onBlocked: (resume) => {
      pendingLeave = resume;
      discardOpen = true;
    },
  });

  $effect(() => {
    setAppDirty('release-sheet', dirty);
  });
  onDestroy(() => setAppDirty('release-sheet', false));

  function issueText(code: NonNullable<FieldIssues[ReleaseField]>): string {
    switch (code) {
      case 'required':
        return m.studio_track_release_required();
      case 'label_required':
        return m.studio_track_release_label_required();
      case 'label_too_long':
        return m.studio_track_release_label_too_long({ max: String(STUDIO_LIMITS.releaseLabel) });
      case 'url_invalid':
        return m.studio_track_release_url_invalid();
      case 'date_invalid':
        return m.studio_track_release_date_invalid();
      case 'date_out_of_range':
        return m.studio_track_release_date_out_of_range();
      case 'note_too_long':
        return m.studio_track_release_note_too_long({ max: String(STUDIO_LIMITS.releaseNote) });
    }
  }

  function fieldError(field: ReleaseErrorField): string {
    const server = serverIssues[field];
    if (server) return server;
    const issue = clientIssues[field as keyof ReleaseForm];
    return (attempted || touched.has(field)) && issue ? issueText(issue) : '';
  }

  function markTouched(field: ReleaseField): void {
    touched.add(field);
  }

  function clearServerError(field?: ReleaseErrorField): void {
    serverIssues = field
      ? Object.fromEntries(Object.entries(serverIssues).filter(([key]) => key !== field))
      : {};
    formError = '';
  }

  function changeDestination(value: string): void {
    if (!DESTINATIONS.some((item) => item.value === value)) return;
    form.destination = value as ReleaseForm['destination'];
    if (form.destination === 'offline') form.url = '';
    clearServerError('destination');
    clearServerError('url');
  }

  async function requestClose(): Promise<void> {
    if (saving) return;
    if (dirty) {
      discardOpen = true;
      return;
    }
    onclose();
  }

  function handleMissingRelease(
    error: unknown,
    session: ReturnType<typeof pageSession.capture>,
  ): boolean {
    const code = studioError(error)?.error;
    if (
      openedReleaseId ? code !== 'release_not_found' && code !== 'not_found' : code !== 'not_found'
    )
      return false;
    if (!session.active) return true;
    if (openedReleaseId) {
      addToast({ type: 'error', message: m.studio_track_release_not_found() });
      void qc.invalidateQueries({ queryKey: studioKeys.releases(openedTrackId), exact: true });
    } else {
      addToast({ type: 'error', message: m.studio_track_not_found() });
    }
    onclose();
    return true;
  }

  async function save(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (saving) return;
    attempted = true;
    serverIssues = {};
    formError = '';
    const submittedForm = { ...form };
    const submittedTrackId = trackId;
    const session = pageSession.capture();
    const submittedIssues = validateReleaseForm(submittedForm, todayLocalIsoDate());
    if (Object.keys(submittedIssues).length > 0) return;

    try {
      if (openedReleaseId) {
        const patch = releasePatchFromDiff(snapshot, submittedForm);
        if (Object.keys(patch).length === 0) return;
        await patchMutation.mutateAsync({ id: openedReleaseId, patch });
      } else {
        await createRelease.mutateAsync(releaseCreateBody(submittedForm));
      }
      if (!session.active || submittedTrackId !== trackId) return;
      addToast({ type: 'success', message: m.studio_track_release_saved() });
      onclose();
    } catch (error) {
      if (handleMissingRelease(error, session)) return;
      if (!session.active || submittedTrackId !== trackId) return;
      const mapped = releaseError(error);
      if (mapped.field) serverIssues = { [mapped.field]: mapped.message };
      else formError = mapped.message;
    }
  }

  let heading = $derived(
    openedReleaseId ? m.studio_track_release_edit_title() : m.studio_track_release_add_title(),
  );
</script>

<Sheet labelledby={titleId} initialFocusSelector="select" onclose={() => void requestClose()}>
  <form class="space-y-5" novalidate onsubmit={save}>
    <header class="flex items-start justify-between gap-4">
      <h2 id={titleId} class="font-display text-xl font-semibold text-text">{heading}</h2>
      <button
        type="button"
        class="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border text-text-muted"
        aria-label={m.common_close()}
        disabled={saving}
        onclick={() => void requestClose()}>×</button
      >
    </header>

    <div class="space-y-1.5">
      <label class="block text-sm font-medium text-text" for={`${idPrefix}-destination`}
        >{m.studio_track_release_destination_label()}</label
      >
      <select
        id={`${idPrefix}-destination`}
        class="min-h-11 w-full rounded-xl border border-border bg-bg px-3 py-2.5 text-sm text-text"
        value={form.destination}
        aria-invalid={fieldError('destination') ? 'true' : undefined}
        aria-describedby={fieldError('destination') ? `${idPrefix}-destination-error` : undefined}
        onblur={() => markTouched('destination')}
        onchange={(event) => changeDestination(event.currentTarget.value)}
      >
        {#each DESTINATIONS as item (item.value)}
          <option value={item.value}>
            {destinationLabel(item.value)}
          </option>
        {/each}
      </select>
      {#if fieldError('destination')}
        <p id={`${idPrefix}-destination-error`} class="text-xs text-danger" role="alert">
          {fieldError('destination')}
        </p>
      {/if}
    </div>

    {#if destination.needsUrl}
      <div class="space-y-1.5">
        <label class="block text-sm font-medium text-text" for={`${idPrefix}-url`}
          >{m.studio_track_release_url_label()}</label
        >
        <input
          id={`${idPrefix}-url`}
          type="url"
          inputmode="url"
          autocomplete="url"
          value={form.url}
          placeholder="https://"
          aria-invalid={fieldError('url') ? 'true' : undefined}
          aria-describedby={fieldError('url') ? `${idPrefix}-url-error` : undefined}
          class="min-h-11 w-full rounded-xl border border-border bg-bg px-3 py-2.5 text-sm text-text outline-none focus:border-accent"
          oninput={(event) => {
            form.url = event.currentTarget.value;
            clearServerError('url');
          }}
          onblur={() => markTouched('url')}
        />
        {#if fieldError('url')}
          <p id={`${idPrefix}-url-error`} class="text-xs text-danger" role="alert">
            {fieldError('url')}
          </p>
        {/if}
      </div>
    {/if}

    <div class="space-y-1.5">
      <label class="block text-sm font-medium text-text" for={`${idPrefix}-label`}
        >{m.studio_track_release_label()}</label
      >
      <input
        id={`${idPrefix}-label`}
        type="text"
        value={form.label}
        aria-required={destination.needsLabel ? 'true' : undefined}
        aria-describedby={fieldError('label')
          ? `${idPrefix}-label-error`
          : `${idPrefix}-label-hint`}
        aria-invalid={fieldError('label') ? 'true' : undefined}
        class="min-h-11 w-full rounded-xl border border-border bg-bg px-3 py-2.5 text-sm text-text outline-none focus:border-accent"
        oninput={(event) => {
          form.label = event.currentTarget.value;
          clearServerError('label');
        }}
        onblur={() => markTouched('label')}
      />
      <p id={`${idPrefix}-label-hint`} class="text-xs text-text-dim">
        {destination.needsLabel
          ? m.studio_track_release_label_required_hint()
          : m.studio_track_release_label_optional_hint()}
        · {codePointLength(form.label)} / {STUDIO_LIMITS.releaseLabel}
      </p>
      {#if fieldError('label')}
        <p id={`${idPrefix}-label-error`} class="text-xs text-danger" role="alert">
          {fieldError('label')}
        </p>
      {/if}
    </div>

    <div class="space-y-1.5">
      <label class="block text-sm font-medium text-text" for={`${idPrefix}-date`}
        >{m.studio_track_release_date_label()}</label
      >
      <div class="flex min-h-11 flex-wrap items-center gap-2">
        <input
          id={`${idPrefix}-date`}
          type="date"
          value={form.released_on}
          aria-label={form.released_on
            ? formatReleaseDate(form.released_on, $locale)
            : m.studio_date_no_date()}
          aria-invalid={fieldError('released_on') ? 'true' : undefined}
          aria-describedby={fieldError('released_on') ? `${idPrefix}-date-error` : undefined}
          class="min-h-11 rounded-xl border border-border bg-bg px-3 py-2 text-sm text-text"
          oninput={(event) => {
            form.released_on = event.currentTarget.value;
            clearServerError('released_on');
          }}
          onblur={() => markTouched('released_on')}
        />
        {#if form.released_on}
          <button
            type="button"
            class="min-h-11 rounded-full px-3 py-2 text-sm text-text-muted hover:bg-surface-hover"
            onclick={() => {
              form.released_on = '';
              clearServerError('released_on');
            }}>{m.studio_date_no_date()}</button
          >
        {:else}
          <button
            type="button"
            class="min-h-11 rounded-full px-3 py-2 text-sm text-accent hover:bg-surface-hover"
            onclick={() => (form.released_on = todayLocalIsoDate())}
            >{m.studio_date_set_today()}</button
          >
        {/if}
      </div>
      {#if fieldError('released_on')}
        <p id={`${idPrefix}-date-error`} class="text-xs text-danger" role="alert">
          {fieldError('released_on')}
        </p>
      {/if}
    </div>

    <div class="space-y-1.5">
      <label class="block text-sm font-medium text-text" for={`${idPrefix}-audio`}
        >{m.studio_track_release_audio_label()}</label
      >
      <select
        id={`${idPrefix}-audio`}
        class="min-h-11 w-full rounded-xl border border-border bg-bg px-3 py-2.5 text-sm text-text"
        value={form.audio_version_id}
        aria-describedby={fieldError('audio_version_id')
          ? `${idPrefix}-audio-error`
          : `${idPrefix}-audio-hint`}
        aria-invalid={fieldError('audio_version_id') ? 'true' : undefined}
        onblur={() => markTouched('audio_version_id')}
        onchange={(event) => {
          form.audio_version_id = event.currentTarget.value;
          clearServerError('audio_version_id');
        }}
      >
        <option value="">{m.studio_track_release_audio_none()}</option>
        {#each versions as audio (audio.id)}
          <option value={audio.id}>
            {m.studio_audio_version_short({ number: String(audio.version_number) })}{audio.label
              ? ` · ${audio.label}`
              : ''}
          </option>
        {/each}
      </select>
      <p id={`${idPrefix}-audio-hint`} class="text-xs text-text-dim">
        {m.studio_track_release_audio_hint()}
      </p>
      {#if fieldError('audio_version_id')}
        <p id={`${idPrefix}-audio-error`} class="text-xs text-danger" role="alert">
          {fieldError('audio_version_id')}
        </p>
      {/if}
    </div>

    <div class="space-y-1.5">
      <label class="block text-sm font-medium text-text" for={`${idPrefix}-note`}
        >{m.studio_track_release_note_label()}</label
      >
      <textarea
        id={`${idPrefix}-note`}
        rows="3"
        value={form.note}
        aria-describedby={fieldError('note') ? `${idPrefix}-note-error` : `${idPrefix}-note-count`}
        aria-invalid={fieldError('note') ? 'true' : undefined}
        class="w-full resize-y rounded-xl border border-border bg-bg px-3 py-2.5 text-sm text-text outline-none focus:border-accent"
        oninput={(event) => {
          form.note = event.currentTarget.value;
          clearServerError('note');
        }}
        onblur={() => markTouched('note')}></textarea>
      <p
        id={`${idPrefix}-note-count`}
        class="text-xs {codePointLength(form.note) > STUDIO_LIMITS.releaseNote
          ? 'text-danger'
          : 'text-text-dim'}"
      >
        {m.studio_track_release_note_count({
          count: String(codePointLength(form.note)),
          max: String(STUDIO_LIMITS.releaseNote),
        })}
      </p>
      {#if fieldError('note')}
        <p id={`${idPrefix}-note-error`} class="text-xs text-danger" role="alert">
          {fieldError('note')}
        </p>
      {/if}
    </div>

    {#if formError}<p class="text-sm text-danger" role="alert">{formError}</p>{/if}

    <SheetActions
      primaryLabel={m.common_save()}
      pending={saving}
      primaryDisabled={openedReleaseId !== null && !hasPatchChanges}
      oncancel={() => void requestClose()}
      onprimary={() => {
        const formElement = document.getElementById(`${idPrefix}-date`)?.closest('form');
        if (formElement instanceof HTMLFormElement) formElement.requestSubmit();
      }}
    />
  </form>
</Sheet>

{#if discardOpen}
  <ConfirmDialog
    title={m.studio_track_release_discard_title()}
    message={m.studio_track_release_discard_message()}
    confirmLabel={m.studio_track_release_discard_confirm()}
    cancelLabel={m.common_cancel()}
    tone="danger"
    onconfirm={() => {
      const resume = pendingLeave;
      pendingLeave = null;
      discardOpen = false;
      if (resume) resume();
      else onclose();
    }}
    oncancel={() => {
      pendingLeave = null;
      discardOpen = false;
    }}
  />
{/if}
