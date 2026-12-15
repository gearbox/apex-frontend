<script lang="ts">
  import { createMutation, useQueryClient } from '@tanstack/svelte-query';
  import type { components } from '$lib/api/types';
  import CopyButton from '$lib/components/ui/CopyButton.svelte';
  import { clearTrackArtworkMutationOptions } from '$lib/queries/studioReleaseKit';
  import { artworkError } from '$lib/studio/formErrors';
  import type { ArtworkOwner } from '$lib/studio/artwork';
  import { addToast } from '$lib/stores/toasts';
  import { componentSession } from '$lib/utils/sessionTracker';
  import ArtworkCard from './ArtworkCard.svelte';
  import ArtworkSheet from './ArtworkSheet.svelte';
  import ReleaseTextSheet from './ReleaseTextSheet.svelte';
  import * as m from '$paraglide/messages';

  type TrackDetail = components['schemas']['TrackDetail'];
  let {
    projectId,
    track,
    projectHasArtwork = false,
    refreshError = false,
    onretry,
  }: {
    projectId: string;
    track: TrackDetail;
    projectHasArtwork?: boolean;
    refreshError?: boolean;
    onretry?: () => void;
  } = $props();

  const qc = useQueryClient();
  const session = componentSession();
  const owner = $derived<ArtworkOwner>({ kind: 'track', projectId, trackId: track.id });
  const clearArtwork = createMutation(() => clearTrackArtworkMutationOptions(qc, projectId));
  let artworkOpen = $state(false);
  let textOpen = $state(false);

  async function removeArtwork(): Promise<void> {
    const captured = session.capture();
    const submittedTrackId = track.id;
    try {
      await clearArtwork.mutateAsync({ trackId: submittedTrackId });
    } catch (error) {
      const message = artworkError(error, owner).message;
      if (!captured.active) addToast({ type: 'error', message });
      else addToast({ type: 'error', message });
    }
  }
</script>

<section class="mt-8 space-y-4" aria-labelledby="release-kit-heading">
  <h2 id="release-kit-heading" class="font-display text-xl font-semibold">
    {m.studio_release_kit()}
  </h2>
  {#if refreshError}<p
      role="status"
      class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-warning/10 p-3 text-sm text-warning"
    >
      {m.studio_refresh_error()}
      <button type="button" class="min-h-11 px-2 underline" onclick={onretry}
        >{m.studio_retry()}</button
      >
    </p>{/if}
  <ArtworkCard
    {owner}
    artwork={track.artwork}
    title={track.title}
    canRemove={track.artwork?.source === 'track'}
    removeLabel={projectHasArtwork ? m.studio_artwork_remove_track() : m.studio_artwork_remove()}
    onchange={() => (artworkOpen = true)}
    onremove={() => void removeArtwork()}
  />
  <div class="grid gap-4 sm:grid-cols-2">
    <article class="space-y-2 rounded-xl border border-border p-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="font-semibold">{m.studio_release_caption()}</h3>
        {#if track.caption}<CopyButton
            text={track.caption}
            label={m.studio_copy_caption()}
            ariaLabel={m.studio_copy_caption()}
          />{/if}
      </div>
      {#if track.caption}<p class="whitespace-pre-wrap break-words">{track.caption}</p>{:else}<p
          class="text-sm text-text-muted"
        >
          {m.studio_release_no_caption()}
        </p>{/if}
    </article>
    <article class="space-y-2 rounded-xl border border-border p-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="font-semibold">{m.studio_release_story()}</h3>
        {#if track.story}<CopyButton
            text={track.story}
            label={m.studio_copy_story()}
            ariaLabel={m.studio_copy_story()}
          />{/if}
      </div>
      {#if track.story}<p class="whitespace-pre-wrap break-words">{track.story}</p>{:else}<p
          class="text-sm text-text-muted"
        >
          {m.studio_release_no_story()}
        </p>{/if}
    </article>
  </div>
  <button
    class="min-h-11 rounded-lg border border-border px-4 text-sm font-semibold"
    type="button"
    onclick={() => (textOpen = true)}>{m.studio_release_edit_texts()}</button
  >
</section>

{#if artworkOpen}{#key `track:${track.id}`}<ArtworkSheet
      {owner}
      title={track.title}
      onclose={() => (artworkOpen = false)}
    />{/key}{/if}
{#if textOpen}<ReleaseTextSheet
    {projectId}
    trackId={track.id}
    caption={track.caption}
    story={track.story}
    onclose={() => (textOpen = false)}
  />{/if}
