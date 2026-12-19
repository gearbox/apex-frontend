<script lang="ts">
  import type { components } from '$lib/api/types';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import { artistProfile } from '$lib/studio/paths';
  import * as m from '$paraglide/messages';

  type Artist = components['schemas']['ArtistOut'];
  let {
    name,
    memberId,
    referenceCount,
    artists = [],
    artistsFailed = false,
    blockers = null,
    isPending = false,
    blocked = false,
    error = '',
    onconfirm,
    oncancel,
  }: {
    name: string;
    memberId: string;
    referenceCount: number;
    artists?: Artist[];
    artistsFailed?: boolean;
    blockers?: number | null;
    isPending?: boolean;
    blocked?: boolean;
    error?: string;
    onconfirm: () => void;
    oncancel: () => void;
  } = $props();
  let performers = $derived(
    artists.filter((artist) => artist.performer_cast_member_id === memberId),
  );
</script>

<ConfirmDialog
  title={m.studio_cast_delete_title()}
  message={m.studio_cast_delete_warning({ name, count: String(referenceCount) })}
  confirmLabel={m.common_delete()}
  cancelLabel={m.common_cancel()}
  tone="danger"
  {isPending}
  error={blocked ? m.studio_cast_delete_blocked({ name }) : error}
  {onconfirm}
  {oncancel}
>
  {#if blocked}
    {#if performers.length > 0}
      <ul class="mt-2 list-disc space-y-1 pl-5">
        {#each performers as artist (artist.id)}
          <li>
            <a class="font-semibold text-accent underline" href={artistProfile(artist.id)}
              >{artist.name}</a
            >
          </li>
        {/each}
      </ul>
    {:else if artistsFailed && blockers !== null}
      <p class="mt-2">{m.studio_cast_artists_count({ count: String(blockers) })}</p>
    {/if}
  {/if}
</ConfirmDialog>
