<script lang="ts">
  import { ArrowDown, ArrowUp, Image, MoreHorizontal, Pencil, Star, Trash2 } from '@lucide/svelte';
  import type { components } from '$lib/api/types';
  import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
  import Media from '$lib/media/Media.svelte';
  import { STUDIO_LIMITS } from '$lib/studio/limits';
  import * as m from '$paraglide/messages';

  type CastMember = components['schemas']['CastMemberOut'];
  type CastReference = components['schemas']['CastReferenceOut'];
  let {
    member,
    busy = false,
    memberGone = false,
    onadd,
    onrename,
    onreplace,
    onsetcover,
    onmove,
    onremove,
  }: {
    member: CastMember;
    busy?: boolean;
    memberGone?: boolean;
    onadd: () => void;
    onrename: (reference: CastReference) => void;
    onreplace: (reference: CastReference) => void;
    onsetcover: (reference: CastReference) => void;
    onmove: (reference: CastReference, move: 'earlier' | 'later') => void;
    onremove: (reference: CastReference) => void;
  } = $props();

  let references = $derived([...member.references].sort((a, b) => a.position - b.position));

  function menuItems(reference: CastReference) {
    const first = reference.position === 0;
    const last = reference.position === references.length - 1;
    return [
      { label: m.studio_cast_reference_rename(), icon: Pencil, onclick: () => onrename(reference) },
      {
        label: m.studio_cast_reference_replace(),
        icon: Image,
        onclick: () => onreplace(reference),
      },
      ...(!first
        ? [
            {
              label: m.studio_cast_reference_set_cover(),
              icon: Star,
              onclick: () => onsetcover(reference),
            },
          ]
        : []),
      ...(!first
        ? [
            {
              label: m.studio_cast_reference_move_earlier(),
              icon: ArrowUp,
              onclick: () => onmove(reference, 'earlier'),
            },
          ]
        : []),
      ...(!last
        ? [
            {
              label: m.studio_cast_reference_move_later(),
              icon: ArrowDown,
              onclick: () => onmove(reference, 'later'),
            },
          ]
        : []),
      {
        label: m.studio_cast_reference_remove(),
        icon: Trash2,
        variant: 'danger' as const,
        onclick: () => onremove(reference),
      },
    ].map((item) => ({ ...item, disabled: memberGone }));
  }
</script>

<div class="grid grid-cols-[repeat(auto-fill,minmax(145px,1fr))] gap-3">
  {#each references as reference (reference.id)}
    <article class="overflow-hidden rounded-xl border border-border bg-surface">
      <div class="relative">
        <Media
          media={reference.media}
          alt=""
          sizes="(min-width: 48rem) 18vw, 45vw"
          class="aspect-square w-full object-cover"
        />
        {#if reference.position === 0}
          <span
            class="absolute left-2 top-2 rounded-full bg-bg/90 px-2 py-1 text-xs font-semibold text-text"
            >{m.studio_cast_cover()}</span
          >
        {/if}
      </div>
      <div class="flex items-center gap-2 p-2">
        <p class="min-w-0 flex-1 truncate text-sm font-medium text-text">{reference.label}</p>
        <ContextMenu items={menuItems(reference)}>
          {#snippet children(menu)}
            <button
              type="button"
              class="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-text-muted hover:bg-surface-hover"
              aria-label={m.studio_cast_reference_actions({ label: reference.label })}
              aria-haspopup="menu"
              aria-expanded={menu.expanded}
              disabled={busy}
              onclick={menu.toggle}><MoreHorizontal size={18} aria-hidden="true" /></button
            >
          {/snippet}
        </ContextMenu>
      </div>
    </article>
  {/each}

  {#if references.length < STUDIO_LIMITS.castReferences}
    <button
      type="button"
      class="flex aspect-square min-h-11 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border text-sm font-semibold text-text-muted hover:border-accent hover:text-accent disabled:opacity-50"
      disabled={busy || memberGone}
      onclick={onadd}
    >
      <span aria-hidden="true" class="text-2xl leading-none">+</span>
      {m.studio_cast_add_reference()}
    </button>
  {:else}
    <p
      class="flex aspect-square items-center justify-center rounded-xl border border-border p-3 text-center text-sm text-text-muted"
    >
      {m.studio_cast_references_count({ count: String(references.length) })}
    </p>
  {/if}
</div>
