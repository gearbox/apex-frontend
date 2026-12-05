<script lang="ts">
  import { createInfiniteQuery, useQueryClient } from '@tanstack/svelte-query';
  import { onMount, tick } from 'svelte';
  import { sunoErrorMessage } from '$lib/integrations/sunoErrors';
  import {
    isUsableSunoVoiceId,
    normalizeVoiceSearch,
    sunoVoicesInfiniteQueryOptions,
    type SunoVoice,
    type SunoVoiceCollection,
  } from '$lib/queries/sunoVoices';
  import * as m from '$paraglide/messages';

  let {
    selectedId,
    artistVoiceId,
    headingLevel = 3,
    onselect,
    oncancel,
  }: {
    selectedId: string | null;
    artistVoiceId: string | null;
    headingLevel?: 2 | 3 | 4 | 5 | 6;
    onselect: (voice: SunoVoice) => void;
    oncancel: () => void;
  } = $props();

  const qc = useQueryClient();
  let collection = $state<SunoVoiceCollection>('own');
  let search = $state('');
  let settledSearch = $state('');
  let searchInput: HTMLInputElement | undefined = $state();
  let pickerRoot: HTMLElement | undefined = $state();
  let brokenCovers = $state<string[]>([]);
  const heading = $derived(`h${headingLevel}` as const);
  const voicesQuery = createInfiniteQuery(() =>
    sunoVoicesInfiniteQueryOptions(qc, { collection, query: settledSearch }),
  );
  const voices = $derived(voicesQuery.data?.pages.flatMap((page) => page.items) ?? []);

  $effect(() => {
    const normalized = normalizeVoiceSearch(search);
    const timer = setTimeout(() => (settledSearch = normalized), 300);
    return () => clearTimeout(timer);
  });

  onMount(() => {
    window.addEventListener('keydown', handleKeydown, true);
    void tick().then(() => searchInput?.focus());
    return () => window.removeEventListener('keydown', handleKeydown, true);
  });

  function handleSearch(event: Event) {
    search = (event.currentTarget as HTMLInputElement).value;
  }

  function handleKeydown(event: KeyboardEvent) {
    if (
      event.key !== 'Escape' ||
      !pickerRoot ||
      !(event.target instanceof Node) ||
      !pickerRoot.contains(event.target)
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    oncancel();
  }

  function imageFailed(id: string) {
    if (!brokenCovers.includes(id)) brokenCovers = [...brokenCovers, id];
  }
</script>

<section
  bind:this={pickerRoot}
  id="suno-voice-picker"
  aria-labelledby="suno-voice-picker-heading"
  tabindex="-1"
  class="space-y-3 rounded-xl border border-border bg-surface p-3"
>
  <svelte:element this={heading} id="suno-voice-picker-heading" class="font-semibold text-text">
    {m.suno_voice_picker_title()}
  </svelte:element>

  <div role="group" aria-label={m.suno_voice_picker_collections()} class="flex gap-2">
    <button
      type="button"
      aria-pressed={collection === 'own'}
      class="rounded-lg border border-border px-3 py-2 text-sm aria-pressed:border-accent aria-pressed:text-accent"
      onclick={() => (collection = 'own')}
    >
      {m.suno_voice_picker_my_voices()}
    </button>
    <button
      type="button"
      aria-pressed={collection === 'loved'}
      class="rounded-lg border border-border px-3 py-2 text-sm aria-pressed:border-accent aria-pressed:text-accent"
      onclick={() => (collection = 'loved')}
    >
      {m.suno_voice_picker_loved()}
    </button>
  </div>

  <div>
    <label for="suno-voice-search" class="mb-1 block text-sm font-medium">
      {m.suno_voice_picker_search()}
    </label>
    <input
      bind:this={searchInput}
      id="suno-voice-search"
      type="search"
      autocomplete="off"
      maxlength="400"
      value={search}
      oninput={handleSearch}
      class="w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm"
    />
  </div>

  {#if voicesQuery.isPending && voices.length === 0}
    <p role="status" class="flex items-center gap-2 text-sm text-text-muted">
      <span
        class="h-4 w-4 animate-spin rounded-full border-2 border-accent border-t-transparent"
        aria-hidden="true"
      ></span>
      {m.common_loading()}
    </p>
  {:else if voicesQuery.isLoadingError}
    <div class="space-y-2" role="alert">
      <p class="text-sm text-danger">
        {sunoErrorMessage(voicesQuery.error) || m.suno_voice_picker_error()}
      </p>
      <button type="button" class="text-sm underline" onclick={() => void voicesQuery.refetch()}>
        {m.common_retry()}
      </button>
    </div>
  {:else}
    {#if voicesQuery.isRefetchError || voicesQuery.isFetchNextPageError}
      <p role="status" class="rounded-lg bg-warning/10 p-2 text-sm text-warning">
        {m.suno_voice_picker_refresh_error()}
        <button
          type="button"
          class="ml-1 underline"
          onclick={() =>
            voicesQuery.isFetchNextPageError
              ? void voicesQuery.fetchNextPage()
              : void voicesQuery.refetch()}
        >
          {m.common_retry()}
        </button>
      </p>
    {/if}

    {#if voices.length === 0}
      <p class="text-sm text-text-muted">
        {#if settledSearch}
          {m.suno_voice_picker_no_matches({ query: settledSearch })}
        {:else if collection === 'own'}
          {m.suno_voice_picker_empty_own()}
        {:else}
          {m.suno_voice_picker_empty_loved()}
        {/if}
      </p>
    {:else}
      <ul
        class="max-h-72 space-y-1 overflow-y-auto"
        class:opacity-60={voicesQuery.isPlaceholderData}
        aria-label={m.suno_voice_picker_results()}
        aria-busy={voicesQuery.isPlaceholderData ? 'true' : undefined}
      >
        {#each voices as voice (voice.id)}
          {@const usable = isUsableSunoVoiceId(voice.id)}
          <li>
            <button
              type="button"
              disabled={!usable || voicesQuery.isPlaceholderData}
              aria-pressed={voice.id === selectedId}
              class="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-60"
              onclick={() => usable && onselect(voice)}
            >
              {#if voice.image_url && !brokenCovers.includes(voice.id)}
                <img
                  src={voice.image_url}
                  alt=""
                  referrerpolicy="no-referrer"
                  loading="lazy"
                  onerror={() => imageFailed(voice.id)}
                  class="h-10 w-10 rounded object-cover"
                />
              {:else}
                <span
                  class="grid h-10 w-10 place-items-center rounded bg-surface-hover"
                  aria-hidden="true">♫</span
                >
              {/if}
              <span class="min-w-0 flex-1 truncate text-sm">{voice.name}</span>
              <span class="flex flex-wrap justify-end gap-1 text-xs">
                {#if voice.id === artistVoiceId}
                  <span class="rounded bg-accent/10 px-1.5 py-0.5 text-accent">
                    {m.suno_voice_picker_artist_badge()}
                  </span>
                {/if}
                {#if voice.id === selectedId}
                  <span class="rounded bg-accent/10 px-1.5 py-0.5 text-accent">
                    {m.suno_voice_picker_selected_badge()}
                  </span>
                {/if}
                {#if !voice.is_owned}
                  <span class="rounded bg-surface-hover px-1.5 py-0.5 text-text-muted">
                    {m.suno_voice_picker_creator_badge()}
                  </span>
                {/if}
                {#if !usable}
                  <span class="rounded bg-warning/10 px-1.5 py-0.5 text-warning">
                    {m.suno_voice_picker_unusable()}
                  </span>
                {/if}
              </span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}

    {#if voicesQuery.hasNextPage}
      <button
        type="button"
        disabled={voicesQuery.isFetchingNextPage}
        class="text-sm font-semibold text-accent underline disabled:opacity-50"
        onclick={() => void voicesQuery.fetchNextPage()}
      >
        {voicesQuery.isFetchingNextPage ? m.common_loading() : m.suno_voice_picker_show_more()}
      </button>
    {/if}
  {/if}

  <div class="flex justify-end border-t border-border pt-2">
    <button type="button" class="rounded-lg px-3 py-2 text-sm" onclick={oncancel}>
      {m.common_cancel()}
    </button>
  </div>
</section>
