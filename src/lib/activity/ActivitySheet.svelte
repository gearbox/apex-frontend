<script lang="ts">
  import { studioTrack } from '$lib/studio/paths';
  import { formatRelativeDate } from '$lib/utils/format';
  import { runKindLabel } from '$lib/studio/runs';
  import { artistInterviewChat } from '$lib/studio/paths';
  import type { ActivityEntry } from './activityStore';
  import Sheet from '$lib/components/shared/Sheet.svelte';
  import * as m from '$paraglide/messages';

  let {
    entries,
    onclose,
    onclear,
  }: {
    entries: ActivityEntry[];
    onclose: () => void;
    onclear: () => void;
  } = $props();
</script>

<Sheet ariaLabel={m.activity_title()} {onclose} panelClass="max-w-xl">
  <div class="flex items-center justify-between gap-3">
    <h2 class="font-display text-xl font-semibold">{m.activity_title()}</h2>
    <div class="flex items-center gap-2">
      {#if entries.length}
        <button
          type="button"
          class="rounded-lg border border-border px-3 py-2 text-sm"
          onclick={onclear}>{m.activity_clear()}</button
        >
      {/if}
      <button
        type="button"
        class="rounded-lg border border-border px-3 py-2 text-sm"
        onclick={onclose}>{m.common_close()}</button
      >
    </div>
  </div>

  {#if entries.length === 0}
    <p
      class="mt-6 rounded-xl border border-dashed border-border p-6 text-center text-sm text-text-muted"
    >
      {m.activity_empty()}
    </p>
  {:else}
    <ol class="mt-5 space-y-2">
      {#each entries as entry (entry.id)}
        <li>
          {#if entry.kind === 'studio_run'}
            {@const kind = runKindLabel(entry.runKind)}
            {@const label =
              entry.status === 'succeeded'
                ? m.activity_ready({
                    kind,
                    track: entry.trackTitle,
                    time: formatRelativeDate(entry.at),
                  })
                : entry.status === 'failed'
                  ? m.activity_failed({
                      kind,
                      track: entry.trackTitle,
                      time: formatRelativeDate(entry.at),
                    })
                  : m.activity_cancelled({
                      kind,
                      track: entry.trackTitle,
                      time: formatRelativeDate(entry.at),
                    })}
            {#if entry.projectId}
              <a
                href={`${studioTrack(entry.projectId, entry.trackId)}?run=${encodeURIComponent(entry.runId)}`}
                class="block rounded-xl border border-border p-4 hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-accent"
                onclick={onclose}
              >
                <span class="font-medium">{label}</span>
                {#if entry.status !== 'succeeded'}<span class="ml-2 text-xs text-text-muted"
                    >{m.studio_run_refunded()}</span
                  >{/if}
              </a>
            {:else}
              <div class="rounded-xl border border-border p-4">
                <span class="font-medium">{label}</span>
                {#if entry.status !== 'succeeded'}<span class="ml-2 text-xs text-text-muted"
                    >{m.studio_run_refunded()}</span
                  >{/if}
              </div>
            {/if}
          {:else if entry.kind === 'suno_generation'}
            {@const label =
              entry.status === 'succeeded'
                ? m.activity_suno_ready({
                    count: String(entry.readySongs),
                    track: entry.trackTitle,
                    time: formatRelativeDate(entry.at),
                  })
                : m.activity_suno_failed({
                    track: entry.trackTitle,
                    time: formatRelativeDate(entry.at),
                  })}
            {#if entry.projectId}
              <a
                href={`${studioTrack(entry.projectId, entry.trackId)}?suno_generation=${encodeURIComponent(entry.generationId)}`}
                class="block rounded-xl border border-border p-4 hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-accent"
                onclick={onclose}><span class="font-medium">{label}</span></a
              >
            {:else}
              <div class="rounded-xl border border-border p-4">
                <span class="font-medium">{label}</span>
              </div>
            {/if}
          {:else if entry.kind === 'memory_draft'}
            {@const label =
              entry.status === 'succeeded'
                ? m.activity_memory_draft_ready({
                    artist: entry.artistName,
                    time: formatRelativeDate(entry.at),
                  })
                : m.activity_memory_draft_failed({
                    artist: entry.artistName,
                    time: formatRelativeDate(entry.at),
                  })}
            {@const href = entry.artistId
              ? `${artistInterviewChat(entry.artistId, entry.chatId)}?memory_draft=${encodeURIComponent(entry.draftId)}`
              : ''}
            {#if href}
              <a
                {href}
                class="block rounded-xl border border-border p-4 hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-accent"
                onclick={onclose}
              >
                <span class="font-medium">{label}</span>
                {#if entry.status === 'failed'}<span class="ml-2 text-xs text-text-muted"
                    >{m.studio_chat_refunded()}</span
                  >{/if}
              </a>
            {:else}
              <div class="rounded-xl border border-border p-4">
                <span class="font-medium">{label}</span>
                {#if entry.status === 'failed'}<span class="ml-2 text-xs text-text-muted"
                    >{m.studio_chat_refunded()}</span
                  >{/if}
              </div>
            {/if}
          {/if}
        </li>
      {/each}
    </ol>
  {/if}
</Sheet>
