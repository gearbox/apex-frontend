<script lang="ts">
  import { autoPagingBlocked } from '$lib/queries/pagination';
  import { createInfiniteQuery } from '@tanstack/svelte-query';
  import type { components } from '$lib/api/types';
  import InfiniteScrollSentinel from '$lib/components/shared/InfiniteScrollSentinel.svelte';
  import Sheet from '$lib/components/shared/Sheet.svelte';
  import { castListInfiniteQueryOptions } from '$lib/queries/studioCast';
  import { castNew } from '$lib/studio/paths';
  import { artistMonogram } from '$lib/studio/artists';
  import Media from '$lib/media/Media.svelte';
  import * as m from '$paraglide/messages';

  let {
    selectedId,
    artistId,
    busy = false,
    error = '',
    onselect,
    onclose,
  }: {
    selectedId: string | null;
    artistId: string;
    busy?: boolean;
    error?: string;
    onselect: (member: components['schemas']['CastMemberSummary']) => void;
    onclose: () => void;
  } = $props();

  const castQuery = createInfiniteQuery(castListInfiniteQueryOptions);
  let members = $derived(castQuery.data?.pages.flatMap((page) => page.items) ?? []);
</script>

<Sheet
  ariaLabel={m.studio_cast_choose_performer()}
  onclose={() => {
    if (!busy) onclose();
  }}
>
  <div class="space-y-4">
    <header class="flex items-start justify-between gap-4">
      <h2 class="font-display text-xl font-semibold text-text">
        {m.studio_cast_choose_performer()}
      </h2>
      <button
        type="button"
        class="min-h-11 rounded-lg px-3 text-sm text-text-muted"
        disabled={busy}
        onclick={onclose}>{m.common_cancel()}</button
      >
    </header>
    {#if error}<p role="alert" class="text-sm text-danger">{error}</p>{/if}
    {#if castQuery.isPending}
      <p role="status" class="py-8 text-center text-sm text-text-muted">{m.common_loading()}</p>
    {:else if castQuery.isLoadingError}
      <div role="alert" class="space-y-3 text-sm text-danger">
        <p>{m.studio_cast_load_error()}</p>
        <button
          type="button"
          class="min-h-11 rounded-lg border border-border px-4 text-text"
          onclick={() => void castQuery.refetch()}>{m.common_retry()}</button
        >
      </div>
    {:else if members.length === 0}
      <div class="space-y-3 py-5 text-center">
        <p class="text-sm text-text-muted">{m.studio_cast_no_members()}</p>
        <a
          href={castNew(artistId)}
          class="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-bg"
          >{m.studio_cast_create_for_artist()}</a
        >
      </div>
    {:else}
      <div class="grid gap-3">
        {#each members as member (member.id)}
          <div class="flex items-center gap-3">
            <div
              class="flex min-w-0 flex-1 items-center gap-3 rounded-xl border border-border bg-surface p-3"
            >
              {#if member.cover}
                <Media
                  media={member.cover}
                  alt=""
                  sizes="3rem"
                  class="h-12 w-12 shrink-0 rounded-lg object-cover"
                />
              {:else}
                <span
                  class="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-accent-glow font-display font-bold text-accent"
                  aria-hidden="true">{artistMonogram(member.name)}</span
                >
              {/if}
              <span class="min-w-0">
                <span class="block truncate font-semibold text-text">{member.name}</span>
                <span class="mt-1 block text-xs text-text-muted"
                  >{m.studio_cast_references_count({ count: String(member.reference_count) })}</span
                >
              </span>
            </div>
            <button
              type="button"
              class="min-h-11 rounded-lg border border-border px-3 text-sm font-semibold disabled:opacity-50"
              disabled={busy || member.id === selectedId}
              aria-current={member.id === selectedId ? 'true' : undefined}
              aria-label={member.id === selectedId
                ? m.studio_cast_current_performer_named({ name: member.name })
                : m.studio_cast_use_member_as_performer({ name: member.name })}
              onclick={() => onselect(member)}
              >{member.id === selectedId
                ? m.studio_cast_current_performer()
                : m.studio_cast_use_as_performer()}</button
            >
          </div>
        {/each}
      </div>
      {#if castQuery.isFetchNextPageError}
        <div role="status" class="text-sm text-warning">
          {m.studio_cast_next_page_error()}
          <button
            type="button"
            class="ml-2 font-semibold text-accent"
            onclick={() => void castQuery.fetchNextPage().catch(() => undefined)}
            >{m.common_retry()}</button
          >
        </div>
      {/if}
      {#if castQuery.hasNextPage}
        <InfiniteScrollSentinel
          onVisible={() => void castQuery.fetchNextPage()}
          disabled={busy || autoPagingBlocked(castQuery)}
        />
      {/if}
    {/if}
    <div class="border-t border-border pt-3 pb-[env(safe-area-inset-bottom)]">
      <button
        type="button"
        class="min-h-11 rounded-lg border border-border px-4 text-sm"
        disabled={busy}
        onclick={onclose}>{m.common_cancel()}</button
      >
    </div>
  </div>
</Sheet>
