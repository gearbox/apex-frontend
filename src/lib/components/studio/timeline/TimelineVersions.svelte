<script lang="ts">
  import { MoreHorizontal } from '@lucide/svelte';
  import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
  import ConfirmDialog from '$lib/components/shared/ConfirmDialog.svelte';
  import Sheet from '$lib/components/shared/Sheet.svelte';
  import type { TimelineSummary, TimelineFormat } from '$lib/queries/studioTimelines';
  import { formatDate } from '$lib/utils/format';
  import * as m from '$paraglide/messages';

  let {
    timelines,
    shownId,
    mode = 'both',
    disabled = false,
    setCurrentPending = false,
    deletePending = false,
    exportPending = false,
    onshow,
    onsetcurrent,
    ondelete,
    onexport,
  }: {
    timelines: TimelineSummary[];
    shownId: string;
    mode?: 'both' | 'mobile' | 'desktop';
    disabled?: boolean;
    setCurrentPending?: boolean;
    deletePending?: boolean;
    exportPending?: boolean;
    onshow: (timeline: TimelineSummary) => void;
    onsetcurrent: (timelineId: string | null) => Promise<void>;
    ondelete: (timelineId: string) => Promise<boolean>;
    onexport: (timeline: TimelineSummary, format: TimelineFormat) => void;
  } = $props();

  let sheetOpen = $state(false);
  let deleteTarget = $state<TimelineSummary | null>(null);
  let deleting = $state(false);
  const newestFirst = $derived([...timelines].sort((a, b) => b.version_number - a.version_number));

  function exportTimeline(timeline: TimelineSummary, format: TimelineFormat) {
    sheetOpen = false;
    onexport(timeline, format);
  }

  function menuItems(timeline: TimelineSummary) {
    const hasChildren = timelines.some((candidate) => candidate.parent_id === timeline.id);
    return [
      { label: m.studio_timeline_show(), onclick: () => onshow(timeline), disabled },
      ...(!timeline.is_current
        ? [
            {
              label: m.studio_timeline_use_current(),
              onclick: () => void onsetcurrent(timeline.id),
              disabled,
              pending: setCurrentPending,
            },
          ]
        : [
            {
              label: m.studio_timeline_stop_using(),
              onclick: () => void onsetcurrent(null),
              disabled,
              pending: setCurrentPending,
            },
          ]),
      {
        label: m.studio_timeline_export_lrc(),
        onclick: () => exportTimeline(timeline, 'lrc'),
        disabled: disabled || exportPending,
        pending: exportPending,
      },
      {
        label: m.studio_timeline_export_srt(),
        onclick: () => exportTimeline(timeline, 'srt'),
        disabled: disabled || exportPending,
        pending: exportPending,
      },
      {
        label: m.common_delete(),
        variant: 'danger' as const,
        disabled: disabled || timeline.is_current || hasChildren,
        hint: timeline.is_current
          ? m.studio_timeline_delete_current_hint()
          : hasChildren
            ? m.studio_timeline_delete_children_hint()
            : undefined,
        onclick: () => {
          deleteTarget = timeline;
        },
        pending: deletePending,
      },
    ];
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    deleting = true;
    try {
      if (await ondelete(deleteTarget.id)) deleteTarget = null;
    } finally {
      deleting = false;
    }
  }
</script>

{#if mode !== 'mobile'}
  <aside
    class="hidden min-w-64 space-y-3 lg:block"
    aria-label={m.studio_timeline_versions({ count: String(timelines.length) })}
  >
    <h2 class="text-base font-semibold text-text">
      {m.studio_timeline_versions({ count: String(timelines.length) })}
    </h2>
    {@render versionList()}
  </aside>
{/if}

{#if mode !== 'desktop'}
  <div class="lg:hidden">
    <button
      type="button"
      class="rounded-lg border border-border px-3 py-2 text-sm font-semibold text-text disabled:opacity-50"
      {disabled}
      onclick={() => (sheetOpen = true)}
      >{m.studio_timeline_versions({ count: String(timelines.length) })}</button
    >
  </div>
{/if}

{#snippet versionList()}
  <ol class="space-y-2">
    {#each newestFirst as timeline (timeline.id)}
      {@const selected = timeline.id === shownId}
      {@const hasChildren = timelines.some((candidate) => candidate.parent_id === timeline.id)}
      <li
        class="rounded-xl border p-3 {selected
          ? 'border-accent bg-accent/5'
          : 'border-border bg-surface'}"
        aria-current={selected ? 'true' : undefined}
      >
        <div class="flex items-start gap-2">
          <button
            type="button"
            class="min-w-0 flex-1 text-left disabled:opacity-50"
            {disabled}
            onclick={() => onshow(timeline)}
          >
            <span class="block text-sm font-semibold text-text"
              >{m.studio_timeline_version({ number: String(timeline.version_number) })}</span
            >
            <span class="mt-1 block text-xs text-text-muted"
              >{timeline.origin === 'aligner'
                ? m.studio_timeline_origin_suno()
                : m.studio_timeline_origin_user()}</span
            >
            <span class="mt-1 block text-xs text-text-muted"
              >{timeline.is_complete
                ? m.studio_timeline_complete()
                : m.studio_timeline_partly_timed()}</span
            >
            <span class="mt-1 block text-xs text-text-dim">{formatDate(timeline.created_at)}</span>
          </button>
          <div class="flex shrink-0 flex-col items-end gap-1">
            {#if timeline.is_current}<span
                class="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] text-accent"
                >{m.studio_timeline_current()}</span
              >{/if}
            <ContextMenu items={menuItems(timeline)}>
              {#snippet children(menu)}
                <button
                  type="button"
                  aria-label={m.studio_timeline_actions({
                    number: String(timeline.version_number),
                  })}
                  aria-haspopup="menu"
                  aria-expanded={menu.expanded}
                  {disabled}
                  onclick={menu.toggle}
                  class="grid h-9 w-9 place-items-center rounded-lg border border-border text-text-muted"
                  ><MoreHorizontal size={17} aria-hidden="true" /></button
                >
              {/snippet}
            </ContextMenu>
          </div>
        </div>
        {#if timeline.parent_id}<p class="mt-2 text-xs text-text-dim">
            {m.studio_timeline_parent({
              number: String(
                timelines.find((item) => item.id === timeline.parent_id)?.version_number ?? '?',
              ),
            })}
          </p>{/if}
        {#if timeline.is_current}<p class="mt-2 text-xs text-text-muted">
            {m.studio_timeline_delete_current_hint()}
          </p>{:else if hasChildren}<p class="mt-2 text-xs text-text-muted">
            {m.studio_timeline_delete_children_hint()}
          </p>{/if}
      </li>
    {/each}
  </ol>
{/snippet}

{#if sheetOpen}
  <Sheet
    ariaLabel={m.studio_timeline_versions({ count: String(timelines.length) })}
    onclose={() => (sheetOpen = false)}
  >
    <div class="mb-4 flex items-center justify-between gap-3">
      <h2 class="text-lg font-semibold text-text">
        {m.studio_timeline_versions({ count: String(timelines.length) })}
      </h2>
      <button
        type="button"
        class="rounded-lg border border-border px-3 py-2 text-sm"
        onclick={() => (sheetOpen = false)}>{m.common_close()}</button
      >
    </div>
    {@render versionList()}
  </Sheet>
{/if}

{#if deleteTarget}
  <ConfirmDialog
    title={m.studio_timeline_delete_title({ number: String(deleteTarget.version_number) })}
    message={m.studio_timeline_delete_confirm({ number: String(deleteTarget.version_number) })}
    confirmLabel={m.common_delete()}
    cancelLabel={m.common_cancel()}
    tone="danger"
    isPending={deleting}
    onconfirm={() => void confirmDelete()}
    oncancel={() => (deleteTarget = null)}
  />
{/if}
