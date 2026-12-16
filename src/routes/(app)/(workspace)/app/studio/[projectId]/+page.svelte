<script lang="ts">
  import { page } from '$app/stores';
  import { createMutation, createQuery, useQueryClient } from '@tanstack/svelte-query';
  import { projectQueryOptions } from '$lib/queries/studioProjects';
  import { artistsQueryOptions } from '$lib/queries/studio';
  import { clearProjectArtworkMutationOptions } from '$lib/queries/studioReleaseKit';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import TrackColumn from '$lib/components/studio/TrackColumn.svelte';
  import ArtworkCard from '$lib/components/studio/kit/ArtworkCard.svelte';
  import ArtworkSheet from '$lib/components/studio/kit/ArtworkSheet.svelte';
  import CopyButton from '$lib/components/ui/CopyButton.svelte';
  import { artworkError } from '$lib/studio/formErrors';
  import type { ArtworkOwner } from '$lib/studio/artwork';
  import { addToast } from '$lib/stores/toasts';
  import { componentSession } from '$lib/utils/sessionTracker';
  import * as m from '$paraglide/messages';

  let id = $derived($page.params.projectId ?? '');
  const qc = useQueryClient();
  const session = componentSession();
  const project = createQuery(() => projectQueryOptions(id));
  const clearArtwork = createMutation(() => clearProjectArtworkMutationOptions(qc, id));
  const artists = createQuery(artistsQueryOptions);
  let artist = $derived(artists.data?.items.find((item) => item.id === project.data?.artist_id));
  let conceptExpanded = $state(false);
  let descriptionExpanded = $state(false);
  let artworkOpen = $state(false);
  let confirmRemoveArtwork = $state(false);
  let owner = $derived<ArtworkOwner>({ kind: 'project', projectId: id });

  $effect(() => {
    void id;
    conceptExpanded = false;
    descriptionExpanded = false;
    artworkOpen = false;
  });

  async function removeArtwork(): Promise<void> {
    const captured = session.capture();
    try {
      await clearArtwork.mutateAsync(undefined);
    } catch (error) {
      const message = artworkError(error, owner).message;
      addToast({ type: 'error', message });
      if (!captured.active) return;
    } finally {
      confirmRemoveArtwork = false;
    }
  }
</script>

{#if project.data}
  <section class="max-w-3xl px-4 py-6 md:p-8">
    <h1 class="font-display text-2xl font-semibold md:text-3xl">{project.data.name}</h1>
    <p class="mt-3 text-text-muted">
      {project.data.release_kind === 'album'
        ? m.studio_album()
        : project.data.release_kind === 'ep'
          ? m.studio_ep()
          : m.studio_single()} · {artist?.name ?? m.studio_no_artist()}
    </p>

    <section class="mt-8 space-y-4" aria-labelledby="album-art-heading">
      <h2 id="album-art-heading" class="font-display text-xl font-semibold">
        {m.studio_album_art()}
      </h2>
      {#if project.isRefetchError}<p
          role="status"
          class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-warning/10 p-3 text-sm text-warning"
        >
          {m.studio_refresh_error()}
          <button
            type="button"
            class="min-h-11 px-2 underline"
            onclick={() => void project.refetch()}>{m.studio_retry()}</button
          >
        </p>{/if}
      <ArtworkCard
        {owner}
        artwork={project.data.artwork}
        title={project.data.name}
        canRemove={project.data.artwork !== null}
        removeDisabled={clearArtwork.isPending}
        onchange={() => (artworkOpen = true)}
        onremove={() => (confirmRemoveArtwork = true)}
      />
      {#if project.data.description}
        <article class="space-y-2 rounded-xl border border-border p-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-semibold">{m.studio_project_description()}</h3>
            <CopyButton
              text={project.data.description}
              label={m.studio_copy_description()}
              ariaLabel={m.studio_copy_description()}
            />
          </div>
          <p
            class="whitespace-pre-wrap break-words md:line-clamp-none"
            class:line-clamp-3={!descriptionExpanded}
          >
            {project.data.description}
          </p>
          <button
            class="min-h-11 text-sm text-accent md:hidden"
            aria-expanded={descriptionExpanded}
            onclick={() => (descriptionExpanded = !descriptionExpanded)}
            >{descriptionExpanded ? m.studio_show_less() : m.studio_show_description()}</button
          >
        </article>
      {:else}
        <p class="rounded-xl border border-border p-4 text-sm text-text-muted">
          {m.studio_project_no_description()}
          <a class="text-accent underline" href={`/app/studio/${id}/settings`}>
            {m.studio_project_add_description()}
          </a>
        </p>
      {/if}
    </section>

    {#if project.data.concept}
      <p class="mt-6 whitespace-pre-wrap md:line-clamp-none" class:line-clamp-3={!conceptExpanded}>
        {project.data.concept}
      </p>
      <button
        class="mt-1 min-h-11 text-sm text-accent md:hidden"
        aria-expanded={conceptExpanded}
        onclick={() => (conceptExpanded = !conceptExpanded)}
        >{conceptExpanded ? m.studio_show_less() : m.studio_show_more()}</button
      >
    {/if}
    <p class="mt-10 hidden text-text-muted md:block">{m.studio_pick_track()}</p>
  </section>
{/if}
<div class="md:hidden"><TrackColumn projectId={id} instance="mobile" /></div>

{#if artworkOpen && project.data}
  {#key `project:${id}`}<ArtworkSheet
      {owner}
      title={project.data.name}
      onclose={() => (artworkOpen = false)}
    />{/key}
{/if}

{#if confirmRemoveArtwork}
  <ConfirmDialog
    title={m.studio_album_art_remove_title()}
    message={m.studio_album_art_remove_message()}
    confirmLabel={m.studio_artwork_remove()}
    cancelLabel={m.common_cancel()}
    tone="danger"
    isPending={clearArtwork.isPending}
    onconfirm={() => void removeArtwork()}
    oncancel={() => (confirmRemoveArtwork = false)}
  />
{/if}
