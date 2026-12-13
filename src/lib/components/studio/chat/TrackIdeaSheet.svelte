<script lang="ts">
  import {
    createInfiniteQuery,
    createMutation,
    createQuery,
    useQueryClient,
  } from '@tanstack/svelte-query';
  import { goto } from '$app/navigation';
  import type { components } from '$lib/api/types';
  import { ApiRequestError } from '$lib/api/errors';
  import { projectsInfiniteQueryOptions } from '$lib/queries/studioProjects';
  import { createTrackMutationOptions, tracksQueryOptions } from '$lib/queries/studioTracks';
  import { componentSession } from '$lib/utils/sessionTracker';
  import { addToast } from '$lib/stores/toasts';
  import { currentUser } from '$lib/stores/auth';
  import { getRunForms } from '$lib/studio/runForms.svelte';
  import { STUDIO_LIMITS } from '$lib/studio/limits';
  import { studioTrack, studioNewProject } from '$lib/studio/paths';
  import { trackCreateError } from '$lib/studio/formErrors';
  import { trackIdeaTitle, exceedsBrief } from '$lib/studio/chat/trackIdea';
  import Sheet from '$lib/components/shared/Sheet.svelte';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import Spinner from '$lib/components/ui/Spinner.svelte';
  import * as m from '$paraglide/messages';

  type Project = components['schemas']['ProjectProfileOut'];
  type Track = components['schemas']['TrackOut'];
  const AUTO_PAGE_LIMIT = 10;
  let {
    artistId,
    artistName,
    excerpt,
    onclose,
  }: {
    artistId: string;
    artistName: string;
    excerpt: { text: string; fromSelection: boolean };
    onclose: () => void;
  } = $props();

  const queryClient = useQueryClient();
  const sessionTracker = componentSession();
  const userId = $derived($currentUser?.id ?? '');
  const projects = createInfiniteQuery(() => projectsInfiniteQueryOptions());
  let expandedProjectId = $state('');
  const tracks = createQuery(() => ({
    ...tracksQueryOptions(expandedProjectId),
    enabled: Boolean(expandedProjectId),
  }));
  const createTrack = createMutation(() =>
    createTrackMutationOptions(queryClient, expandedProjectId || 'none'),
  );
  let trackError = $state('');
  let replaceOpen = $state(false);
  let replaceTarget: { projectId: string; trackId: string } | null = null;
  let listedProjects = $derived(
    projects.data?.pages
      .flatMap((page) => page.items)
      .filter((project) => project.artist_id === artistId) ?? [],
  );

  $effect(() => {
    const pages = projects.data?.pages.length ?? 0;
    if (
      pages > 0 &&
      pages < AUTO_PAGE_LIMIT &&
      projects.hasNextPage &&
      !projects.isFetching &&
      !projects.isLoadingError &&
      !projects.isFetchNextPageError
    ) {
      void projects.fetchNextPage();
    }
  });

  async function navigateToTrack(projectId: string, trackId: string): Promise<void> {
    const forms = getRunForms(userId, trackId);
    forms.plan.brief = excerpt.text;
    await goto(`${studioTrack(projectId, trackId)}?compose=plan`);
  }

  function choose(projectId: string, trackId: string): void {
    const forms = getRunForms(userId, trackId);
    if (forms.plan.brief.trim() && forms.plan.brief !== excerpt.text) {
      replaceTarget = { projectId, trackId };
      replaceOpen = true;
      return;
    }
    void navigateToTrack(projectId, trackId);
  }

  function trackIdeaCreateError(error: unknown): string {
    return error instanceof ApiRequestError &&
      error.status_code === 409 &&
      error.error === 'track_limit_reached'
      ? m.studio_chat_track_idea_track_limit()
      : trackCreateError(error);
  }

  async function createTrackFromExcerpt(project: Project): Promise<void> {
    if (createTrack.isPending || project.track_count >= STUDIO_LIMITS.tracksPerProject) return;
    trackError = '';
    const session = sessionTracker.capture();
    try {
      const created: Track = await createTrack.mutateAsync({ title: trackIdeaTitle(excerpt.text) });
      getRunForms(userId, created.id).plan.brief = excerpt.text;
      if (!session.active) {
        addToast({
          type: 'success',
          message: m.studio_chat_track_idea_created(),
          action: {
            label: m.common_open(),
            href: `${studioTrack(project.library_project_id, created.id)}?compose=plan`,
          },
        });
        return;
      }
      void goto(`${studioTrack(project.library_project_id, created.id)}?compose=plan`);
    } catch (error) {
      const message = trackIdeaCreateError(error);
      if (!session.active) {
        if (message) addToast({ type: 'error', message });
        return;
      }
      trackError = message;
    }
  }

  function confirmReplace(): void {
    const target = replaceTarget;
    replaceOpen = false;
    replaceTarget = null;
    if (target) void navigateToTrack(target.projectId, target.trackId);
  }

  function projectTracksId(projectId: string): string {
    return `track-idea-project-${projectId}`;
  }
</script>

<Sheet ariaLabel={m.studio_chat_track_idea()} {onclose} panelClass="max-w-2xl">
  <div class="mb-4 flex items-center justify-between gap-3">
    <h2 class="font-display text-xl font-semibold">{m.studio_chat_track_idea()}</h2>
    <button
      type="button"
      class="rounded-lg border border-border px-3 py-2 text-sm"
      onclick={onclose}>{m.common_close()}</button
    >
  </div>

  <div class="mb-5 space-y-2">
    <p
      class="max-h-32 overflow-hidden whitespace-pre-wrap rounded-xl border border-border bg-surface p-3 text-sm text-text"
    >
      {excerpt.text}
    </p>
    {#if excerpt.fromSelection}<p class="text-xs font-semibold text-accent">
        {m.studio_chat_track_idea_selection()}
      </p>{/if}
    {#if exceedsBrief(excerpt.text)}<p class="text-sm text-warning" role="status">
        {m.studio_chat_track_idea_too_long({ max: String(STUDIO_LIMITS.runBrief) })}
      </p>{/if}
    <p class="text-xs text-text-muted">{m.studio_chat_track_idea_note()}</p>
  </div>

  {#if projects.isPending}
    <div class="flex items-center justify-center py-8" role="status">
      <Spinner label={m.common_loading()} />
    </div>
  {:else if projects.isLoadingError && !projects.data}
    <div class="space-y-3 rounded-xl border border-border p-4 text-center" role="alert">
      <p class="text-sm text-text-muted">{m.studio_chat_track_idea_projects_error()}</p>
      <button
        type="button"
        class="font-semibold text-accent underline"
        onclick={() => void projects.refetch()}>{m.common_retry()}</button
      >
    </div>
  {:else if listedProjects.length === 0 && projects.isFetchingNextPage}
    <div class="flex items-center justify-center py-8" role="status">
      <Spinner label={m.common_loading()} />
    </div>
  {:else if listedProjects.length === 0 && !projects.hasNextPage}
    <div class="rounded-xl border border-dashed border-border p-5 text-center">
      <p class="text-sm text-text-muted">
        {m.studio_chat_track_idea_no_projects({ artist: artistName })}
      </p>
      <a
        class="mt-3 inline-block font-semibold text-accent underline"
        href={studioNewProject(artistId)}
        onclick={onclose}>{m.studio_chat_track_idea_new_project()}</a
      >
    </div>
  {:else}
    {#if projects.isRefetchError || projects.isFetchNextPageError}<p
        class="mb-3 text-sm text-warning"
        role="status"
      >
        {m.studio_chat_track_idea_projects_error()}
        <button
          type="button"
          class="ml-2 font-semibold underline"
          onclick={() =>
            void (projects.isFetchNextPageError ? projects.fetchNextPage() : projects.refetch())}
          >{m.common_retry()}</button
        >
      </p>{/if}
    <ul class="space-y-2">
      {#each listedProjects as project (project.library_project_id)}
        <li class="rounded-xl border border-border">
          <button
            type="button"
            class="flex w-full items-center justify-between gap-3 p-4 text-left"
            aria-expanded={expandedProjectId === project.library_project_id}
            aria-controls={projectTracksId(project.library_project_id)}
            onclick={() => {
              expandedProjectId =
                expandedProjectId === project.library_project_id ? '' : project.library_project_id;
              trackError = '';
            }}
          >
            <span class="min-w-0 truncate font-semibold">{project.name}</span>
            <span
              class="shrink-0 text-xs text-text-muted"
              aria-label={m.studio_track_count({ count: String(project.track_count) })}
              >{project.track_count} / {STUDIO_LIMITS.tracksPerProject}</span
            >
          </button>
          {#if expandedProjectId === project.library_project_id}
            <div
              id={projectTracksId(project.library_project_id)}
              class="space-y-2 border-t border-border p-3"
            >
              {#if tracks.isPending}
                <Spinner size="sm" label={m.common_loading()} />
              {:else if tracks.isLoadingError && !tracks.data}
                <p class="text-sm text-warning" role="alert">
                  {m.studio_chat_track_idea_projects_error()}
                  <button
                    type="button"
                    class="ml-2 font-semibold underline"
                    onclick={() => void tracks.refetch()}>{m.common_retry()}</button
                  >
                </p>
              {:else}
                {#if tracks.isRefetchError}<p class="text-xs text-warning" role="status">
                    {m.studio_chat_track_idea_projects_error()}
                    <button
                      type="button"
                      class="ml-1 underline"
                      onclick={() => void tracks.refetch()}>{m.common_retry()}</button
                    >
                  </p>{/if}
                <ul class="space-y-1">
                  {#each tracks.data ?? [] as track (track.id)}
                    <li>
                      <button
                        type="button"
                        class="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-surface-hover"
                        onclick={() => choose(project.library_project_id, track.id)}
                        >{track.title}</button
                      >
                    </li>
                  {/each}
                </ul>
                {#if project.track_count < STUDIO_LIMITS.tracksPerProject}
                  <button
                    type="button"
                    class="w-full rounded-lg border border-border px-3 py-2 text-sm font-semibold text-accent disabled:opacity-50"
                    disabled={createTrack.isPending}
                    onclick={() => void createTrackFromExcerpt(project)}
                  >
                    {createTrack.isPending
                      ? m.studio_saving()
                      : m.studio_chat_track_idea_new_track({ project: project.name })}
                  </button>
                {/if}
                {#if trackError}<p class="text-sm text-danger" role="alert">{trackError}</p>{/if}
              {/if}
            </div>
          {/if}
        </li>
      {/each}
    </ul>
    {#if projects.hasNextPage && (projects.data?.pages.length ?? 0) >= AUTO_PAGE_LIMIT}
      <button
        type="button"
        class="mt-3 w-full rounded-xl border border-border px-4 py-2.5 text-sm font-semibold"
        disabled={projects.isFetchingNextPage}
        onclick={() => void projects.fetchNextPage()}
      >
        {projects.isFetchingNextPage ? m.common_loading() : m.common_load_more()}
      </button>
    {/if}
  {/if}
</Sheet>

{#if replaceOpen}
  <ConfirmDialog
    title={m.studio_chat_track_idea_replace_title()}
    message={m.studio_chat_track_idea_replace_message()}
    confirmLabel={m.studio_chat_track_idea_replace()}
    cancelLabel={m.common_cancel()}
    onconfirm={confirmReplace}
    oncancel={() => {
      replaceOpen = false;
      replaceTarget = null;
    }}
  />
{/if}
