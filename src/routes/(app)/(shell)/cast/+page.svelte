<script lang="ts">
  import { autoPagingBlocked } from '$lib/queries/pagination';
  import { createInfiniteQuery } from '@tanstack/svelte-query';
  import { Plus } from '@lucide/svelte';
  import { castListInfiniteQueryOptions } from '$lib/queries/studioCast';
  import ArtistsCastSwitch from '$lib/components/studio/cast/ArtistsCastSwitch.svelte';
  import CastMemberCard from '$lib/components/studio/cast/CastMemberCard.svelte';
  import InfiniteScrollSentinel from '$lib/components/shared/InfiniteScrollSentinel.svelte';
  import Spinner from '$lib/components/ui/Spinner.svelte';
  import { castNew } from '$lib/studio/paths';
  import * as m from '$paraglide/messages';

  const castQuery = createInfiniteQuery(castListInfiniteQueryOptions);
  let members = $derived(castQuery.data?.pages.flatMap((page) => page.items) ?? []);
</script>

<svelte:head>
  <title>{m.studio_cast_title()}</title>
</svelte:head>

<section class="mx-auto w-full max-w-6xl px-4 py-6 md:px-8 md:py-10">
  <header class="mb-6 flex flex-wrap items-end justify-between gap-4">
    <div>
      <h1 class="font-display text-3xl font-semibold tracking-tight text-text md:text-4xl">
        {m.studio_cast_title()}
      </h1>
      <div class="mt-4"><ArtistsCastSwitch /></div>
    </div>
    {#if members.length > 0 && !castQuery.isLoadingError}
      <a
        href={castNew()}
        class="inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-bg transition hover:brightness-110"
      >
        <Plus size={17} aria-hidden="true" />{m.studio_cast_new_member()}
      </a>
    {/if}
  </header>

  {#if castQuery.isRefetchError}
    <div
      role="status"
      class="mb-4 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-text"
    >
      {m.studio_cast_refresh_error()}
      <button
        type="button"
        class="ml-2 font-semibold text-accent"
        onclick={() => void castQuery.refetch()}
      >
        {m.common_retry()}
      </button>
    </div>
  {/if}

  {#if castQuery.isPending}
    <div class="flex min-h-64 items-center justify-center" role="status" aria-live="polite">
      <Spinner size="2xl" label={m.common_loading()} />
    </div>
  {:else if castQuery.isLoadingError}
    <div
      class="mx-auto max-w-lg rounded-2xl border border-border bg-surface p-6 text-center"
      role="alert"
    >
      <h2 class="font-display text-2xl font-semibold text-text">
        {m.studio_cast_load_error_title()}
      </h2>
      <p class="mt-2 text-sm text-text-muted">{m.studio_cast_load_error()}</p>
      <button
        type="button"
        class="mt-5 min-h-11 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-bg"
        onclick={() => void castQuery.refetch()}
      >
        {m.common_retry()}
      </button>
    </div>
  {:else if members.length === 0}
    <div
      class="mx-auto flex min-h-[50vh] max-w-2xl flex-col items-center justify-center py-10 text-center"
    >
      <h2 class="font-display text-2xl font-semibold text-text">{m.studio_cast_empty_title()}</h2>
      <p class="mt-3 max-w-xl text-sm leading-6 text-text-muted">
        {m.studio_cast_empty_description()}
      </p>
      <a
        href={castNew()}
        class="mt-7 inline-flex min-h-11 items-center gap-2 rounded-xl bg-accent px-5 py-3 text-sm font-semibold text-bg shadow-sm transition hover:brightness-110"
      >
        <Plus size={17} aria-hidden="true" />{m.studio_cast_first_member()}
      </a>
    </div>
  {:else}
    <div class="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
      {#each members as member (member.id)}
        <CastMemberCard {member} />
      {/each}
    </div>
    {#if castQuery.isFetchNextPageError}
      <div
        role="status"
        class="mt-5 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm text-text"
      >
        {m.studio_cast_next_page_error()}
        <button
          type="button"
          class="ml-2 font-semibold text-accent"
          onclick={() => void castQuery.fetchNextPage().catch(() => undefined)}
        >
          {m.common_retry()}
        </button>
      </div>
    {/if}
    {#if castQuery.hasNextPage}
      <InfiniteScrollSentinel
        onVisible={() => void castQuery.fetchNextPage()}
        disabled={autoPagingBlocked(castQuery)}
      />
    {/if}
  {/if}
</section>
