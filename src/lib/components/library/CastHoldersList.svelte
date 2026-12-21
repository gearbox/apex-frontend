<script lang="ts">
  import { createQuery } from '@tanstack/svelte-query';
  import { castHoldingQueryOptions } from '$lib/queries/studioCast';
  import { castMember } from '$lib/studio/paths';
  import { artistMonogram } from '$lib/studio/artists';
  import Media from '$lib/media/Media.svelte';
  import * as m from '$paraglide/messages';

  let { assetRef }: { assetRef: string } = $props();
  const sectionId = $props.id();
  const holdersQuery = createQuery(() => castHoldingQueryOptions(assetRef));
</script>

{#if holdersQuery.isPending}
  <div
    class="h-12 animate-pulse rounded-xl bg-surface-hover"
    role="status"
    aria-label={m.common_loading()}
  ></div>
{:else if holdersQuery.data?.items.length}
  <section aria-labelledby={sectionId} class="space-y-2">
    <h3 id={sectionId} class="text-sm font-semibold text-text">{m.studio_cast_used_by()}</h3>
    <ul class="space-y-2">
      {#each holdersQuery.data.items as member (member.id)}
        <li>
          <a
            href={castMember(member.id)}
            class="flex min-h-12 items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2 transition-colors hover:bg-surface-hover"
          >
            {#if member.cover}
              <Media
                media={member.cover}
                alt=""
                sizes="2.5rem"
                class="h-10 w-10 shrink-0 rounded-lg object-cover"
              />
            {:else}
              <span
                aria-hidden="true"
                class="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-accent-glow text-sm font-bold text-accent"
              >
                {artistMonogram(member.name)}
              </span>
            {/if}
            <span class="min-w-0 flex-1 truncate text-sm font-medium text-text">{member.name}</span>
          </a>
        </li>
      {/each}
    </ul>
    {#if holdersQuery.isRefetchError}
      <p role="status" class="text-sm text-warning">
        {m.studio_cast_holders_load_error()}
        <button
          type="button"
          class="ml-2 font-semibold text-accent"
          onclick={() => void holdersQuery.refetch()}
        >
          {m.common_retry()}
        </button>
      </p>
    {/if}
  </section>
{:else if holdersQuery.isLoadingError}
  <div
    role="status"
    class="rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-text"
  >
    {m.studio_cast_holders_load_error()}
    <button
      type="button"
      class="ml-2 font-semibold text-accent"
      onclick={() => void holdersQuery.refetch()}
    >
      {m.common_retry()}
    </button>
  </div>
{/if}
