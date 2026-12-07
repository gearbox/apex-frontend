<script lang="ts">
  import { createInfiniteQuery, useQueryClient } from '@tanstack/svelte-query';
  import { AudioLines } from '@lucide/svelte';
  import type { Snippet } from 'svelte';
  import type { components } from '$lib/api/types';
  import { ApiRequestError } from '$lib/api/errors';
  import {
    noteSunoConnectionError,
    sunoKeys,
    sunoSongsInfiniteQueryOptions,
  } from '$lib/queries/sunoLink';
  import { sunoErrorMessage } from '$lib/integrations/sunoErrors';
  import { formatCountdown, formatRelativeDate } from '$lib/utils/format';
  import * as m from '$paraglide/messages';

  type SunoSong = components['schemas']['SunoSongOut'];
  let {
    enabled,
    disabled = false,
    busyId = null,
    onpick,
    banner,
  }: {
    enabled: boolean;
    disabled?: boolean;
    busyId?: string | null;
    onpick: (song: SunoSong) => void;
    banner?: Snippet;
  } = $props();

  const qc = useQueryClient();
  const songs = createInfiniteQuery(() => ({ ...sunoSongsInfiniteQueryOptions(), enabled }));
  let brokenCovers = $state<string[]>([]);
  let rows = $derived(songs.data?.pages.flatMap((page) => page.items) ?? []);

  $effect(() => {
    if (!songs.error) return;
    if (songs.error instanceof ApiRequestError && songs.error.error === 'invalid_cursor') {
      void qc.resetQueries({ queryKey: sunoKeys.songs() });
    } else noteSunoConnectionError(qc, songs.error);
  });
</script>

<div class="space-y-3">
  {#if songs.isPending}<p role="status">{m.common_loading()}</p>
  {:else if songs.isLoadingError && !(songs.error instanceof ApiRequestError && songs.error.error === 'invalid_cursor')}
    <p role="alert">
      {songs.error instanceof ApiRequestError && songs.error.error === 'suno_access_not_enabled'
        ? m.suno_access_not_enabled()
        : sunoErrorMessage(songs.error) || m.suno_songs_error()}
    </p>
    {#if songs.error instanceof ApiRequestError && songs.error.error === 'suno_access_not_enabled'}<a
        href="https://suno.com/mcp"
        target="_blank"
        rel="noopener noreferrer"
        class="underline">{m.suno_access_not_enabled_link()}</a
      >{/if}
    <button type="button" class="underline" onclick={() => void songs.refetch()}>
      {m.common_retry()}
    </button>
  {:else}
    {#if songs.isError && rows.length && !(songs.error instanceof ApiRequestError && songs.error.error === 'invalid_cursor')}
      <p role="status">
        {m.suno_songs_error()}
        <button
          type="button"
          class="underline"
          onclick={() =>
            songs.isFetchNextPageError ? void songs.fetchNextPage() : void songs.refetch()}
          >{m.common_retry()}</button
        >
      </p>
    {/if}
    {#if banner}{@render banner()}{/if}
    {#if !rows.length}<p>{m.suno_songs_empty()}</p>{/if}
    <ul class="space-y-2">
      {#each rows as song (song.id)}
        <li>
          <button
            type="button"
            disabled={song.duration_ms === null || disabled || busyId !== null}
            onclick={() => onpick(song)}
            class="flex w-full items-center gap-3 rounded-lg border border-border p-2 text-left disabled:opacity-50"
          >
            {#if song.image_url && !brokenCovers.includes(song.id)}<img
                src={song.image_url}
                alt=""
                referrerpolicy="no-referrer"
                loading="lazy"
                decoding="async"
                onerror={() => (brokenCovers = [...brokenCovers, song.id])}
                class="h-12 w-12 rounded object-cover"
              />{:else}<AudioLines class="h-12 w-12 p-2" aria-hidden="true" />{/if}
            <span class="min-w-0 flex-1"
              ><span class="block truncate font-semibold">{song.title}</span>
              <span class="text-xs text-text-muted"
                >{song.duration_ms === null
                  ? m.suno_song_generating()
                  : formatCountdown(song.duration_ms)} · {formatRelativeDate(song.created_at)}</span
              ></span
            >
            {#if !song.has_lyrics}<span class="text-xs">{m.suno_song_no_lyrics()}</span>{/if}
            {#if busyId === song.id}<span class="text-xs">{m.suno_fill_reading()}</span>{/if}
          </button>
        </li>
      {/each}
    </ul>
    {#if songs.hasNextPage}<button
        type="button"
        class="underline"
        disabled={songs.isFetchingNextPage}
        onclick={() => void songs.fetchNextPage()}
        >{songs.isFetchingNextPage ? m.common_loading() : m.suno_songs_show_more()}</button
      >{/if}
  {/if}
</div>
