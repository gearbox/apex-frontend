<script lang="ts">
  import type { components } from '$lib/api/types';
  import { artistMonogram } from '$lib/studio/artists';
  import { castMember } from '$lib/studio/paths';
  import Media from '$lib/media/Media.svelte';
  import * as m from '$paraglide/messages';

  let { member }: { member: components['schemas']['CastMemberSummary'] } = $props();
</script>

<a
  href={castMember(member.id)}
  class="group flex min-w-0 items-center gap-4 rounded-2xl border border-border bg-surface p-4 transition hover:border-border-active hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
>
  {#if member.cover}
    <Media
      media={member.cover}
      alt=""
      sizes="4rem"
      class="h-16 w-16 shrink-0 rounded-xl object-cover"
    />
  {:else}
    <span
      class="grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-accent-glow font-display text-xl font-bold text-accent"
      aria-hidden="true">{artistMonogram(member.name)}</span
    >
  {/if}
  <span class="min-w-0 flex-1">
    <span class="block truncate font-display text-lg font-semibold text-text">{member.name}</span>
    {#if member.appearance}
      <span class="mt-1 block truncate text-sm text-text-muted">{member.appearance}</span>
    {/if}
    <span class="mt-2 block text-xs text-text-dim">
      {m.studio_cast_references_count({ count: String(member.reference_count) })}
    </span>
  </span>
</a>
