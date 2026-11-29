<script lang="ts">
  import { createMutation, useQueryClient } from '@tanstack/svelte-query';
  import {
    Circle,
    CircleCheck,
    Heart,
    Image as ImageIcon,
    Layers,
    EllipsisVertical,
    Video,
    AudioLines,
    Pin,
  } from '@lucide/svelte';
  import Media from '$lib/media/Media.svelte';
  import ContextMenu from '$lib/components/shared/ContextMenu.svelte';
  import SwipeToDelete from '$lib/components/shared/SwipeToDelete.svelte';
  import { favoriteMutationOptions } from '$lib/queries/library';
  import {
    resolveLibraryAction,
    libraryActionGroup,
    libraryActionLabel,
    filterVisibleLibraryActions,
    canUseLibraryReference,
    LIBRARY_ACTION_ICONS,
    type LibraryActionDeps,
  } from './actions';
  import { createActionController, type ActionController } from './actionController.svelte';
  import { prewarmMedia } from '$lib/media/save/prewarm';
  import type { GenerationMode } from '$lib/utils/generationModes';
  import type { MediaSlot } from '$lib/utils/mediaSlots';
  import { EXPIRES_SOON_MS } from '$lib/utils/constants';
  import { timeAgo, formatCountdown } from '$lib/utils/format';
  import { assetLabel } from '$lib/utils/assetName';
  import type { components } from '$lib/api/types';
  import * as m from '$paraglide/messages';

  type LibraryAssetItem = components['schemas']['LibraryAssetItem'];

  let {
    item,
    onclick,
    onDelete,
    onRename,
    onExtractFrame,
    onViewSettings,
    selectable = false,
    selected = false,
    onToggleSelect,
    bulkError = false,
    availableModes,
    availableRoles = new Set<MediaSlot>(),
    providersReady = true,
    actionDeps,
    actionController = createActionController(),
  }: {
    item: LibraryAssetItem;
    onclick: () => void;
    onDelete: (item: LibraryAssetItem) => void;
    onRename?: (item: LibraryAssetItem) => void;
    onExtractFrame?: (item: LibraryAssetItem) => void;
    onViewSettings?: (item: LibraryAssetItem) => void;
    /** Selection mode makes card taps toggle rather than open the details sheet. */
    selectable?: boolean;
    selected?: boolean;
    onToggleSelect?: (item: LibraryAssetItem) => void;
    /** Returned by a failed bulk request; stays visible until the next bulk attempt/filter change. */
    bulkError?: boolean;
    /** Gates navigation actions (remix/animate/extend/etc.) to modes an enabled model supports. */
    availableModes: ReadonlySet<GenerationMode>;
    /** Gates role-based actions (use_as_first_frame/use_as_last_frame) to actually-enabled role capability. */
    availableRoles?: ReadonlySet<MediaSlot>;
    /** Avoids context-menu actions appearing after the providers query settles. */
    providersReady?: boolean;
    actionDeps: LibraryActionDeps;
    /** AssetGrid supplies one controller so grid actions serialize across cards. */
    actionController?: ActionController;
  } = $props();

  const isVideo = $derived(item.media.media_type === 'video');
  const isAudio = $derived(item.media.media_type === 'audio');
  const isExpiringSoon = $derived.by(() => {
    if (item.held) return false;
    const remaining = new Date(item.expires_at).getTime() - Date.now();
    return remaining > 0 && remaining < EXPIRES_SOON_MS;
  });

  const queryClient = useQueryClient();
  const favoriteMutation = createMutation(() => favoriteMutationOptions(queryClient));
  const canUseReference = $derived(
    canUseLibraryReference(actionDeps.providers, item.media.media_type),
  );

  function toggleFavorite() {
    favoriteMutation.mutate({ assetRef: item.asset_ref, favorite: !item.is_favorite });
  }

  let contextMenu: ReturnType<typeof ContextMenu> | undefined = $state();
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;
  let longPressStart: { x: number; y: number } | null = null;
  let suppressCardClickUntil = 0;

  function clearLongPress() {
    if (longPressTimer) clearTimeout(longPressTimer);
    longPressTimer = null;
    longPressStart = null;
  }

  function handleTouchStart(event: TouchEvent) {
    if (!onToggleSelect || event.touches.length !== 1) return;
    const touch = event.touches[0];
    longPressStart = { x: touch.clientX, y: touch.clientY };
    longPressTimer = setTimeout(() => {
      suppressCardClickUntil = Date.now() + 500;
      onToggleSelect(item);
      clearLongPress();
    }, 450);
  }

  function handleTouchMove(event: TouchEvent) {
    if (!longPressStart || event.touches.length !== 1) return;
    const touch = event.touches[0];
    // Let a normal scroll or SwipeToDelete gesture win; long press never prevents touch events.
    if (Math.hypot(touch.clientX - longPressStart.x, touch.clientY - longPressStart.y) > 8) {
      clearLongPress();
    }
  }

  function handleCardClick() {
    if (Date.now() < suppressCardClickUntil) return;
    if (selectable && onToggleSelect) {
      onToggleSelect(item);
      return;
    }
    onclick();
  }

  function handleSelectionControlClick(event: MouseEvent) {
    event.stopPropagation();
    onToggleSelect?.(item);
  }

  /**
   * The card and SwipeToDelete both listen for touch events above this button. Keep an
   * explicit selection tap out of those gesture handlers so a held tap cannot start the
   * card long-press timer and toggle the item a second time.
   */
  function stopSelectionTouchPropagation(event: TouchEvent) {
    event.stopPropagation();
  }

  const menuItems = $derived(
    (providersReady
      ? filterVisibleLibraryActions(item.available_actions, {
          availableModes,
          availableRoles,
          canUseReference,
          generationType: item.generation_type,
        })
      : []
    )
      .map((action) => {
        const handler = resolveLibraryAction(
          action,
          item,
          {
            onDelete: () => onDelete(item),
            onFavorite: toggleFavorite,
            onRename: onRename ? () => onRename(item) : undefined,
            onExtractFrame: onExtractFrame ? () => onExtractFrame(item) : undefined,
            onViewSettings: onViewSettings ? () => onViewSettings(item) : undefined,
          },
          actionDeps,
        );
        if (!handler) return null;
        const group = libraryActionGroup(action);
        const key = `${item.asset_ref}:${action}`;
        return {
          label: libraryActionLabel(action, item.is_favorite),
          icon: LIBRARY_ACTION_ICONS[action],
          variant: action === 'delete' ? ('danger' as const) : ('default' as const),
          onclick: group ? () => actionController.run(key, group, handler) : handler,
          onpointerdown: action === 'share' ? () => prewarmMedia(item.media) : undefined,
          disabled:
            group === 'navigate'
              ? actionController.isGroupPending('navigate')
              : group === 'save'
                ? actionController.isPending(key)
                : false,
          pending: group ? actionController.isPending(key) : false,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== null),
  );
</script>

<ContextMenu bind:this={contextMenu} items={menuItems}>
  <SwipeToDelete
    ondelete={() => onDelete(item)}
    disabled={!item.available_actions.includes('delete')}
  >
    <div
      role="presentation"
      class="group relative aspect-square w-full overflow-hidden rounded-xl border border-border bg-surface [contain-intrinsic-size:auto_180px] [content-visibility:auto] transition-all hover:border-border-active hover:shadow-lg {bulkError
        ? 'ring-2 ring-danger ring-offset-1 ring-offset-bg'
        : ''}"
      ontouchstart={handleTouchStart}
      ontouchmove={handleTouchMove}
      ontouchend={clearLongPress}
      ontouchcancel={clearLongPress}
    >
      <!-- Full-cover click target — sits behind the smaller action buttons below, which
           paint over it in DOM order, so a single element hierarchy has no nested buttons. -->
      <button
        onclick={handleCardClick}
        class="absolute inset-0 z-0"
        aria-label={assetLabel(item, m.library_details_title())}
      ></button>

      {#if onToggleSelect}
        <button
          type="button"
          onclick={handleSelectionControlClick}
          ontouchstart={stopSelectionTouchPropagation}
          ontouchmove={stopSelectionTouchPropagation}
          ontouchend={stopSelectionTouchPropagation}
          ontouchcancel={stopSelectionTouchPropagation}
          class="absolute left-0 top-0 z-10 flex h-11 w-11 touch-manipulation items-center justify-center rounded-full"
          aria-label={m.library_select()}
          aria-pressed={selected}
          data-testid="library-selection-control"
        >
          <span
            class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-black/50 text-white transition-colors {selected
              ? 'bg-accent'
              : ''}"
          >
            {#if selected}
              <CircleCheck
                data-testid="library-selection-check"
                size={22}
                strokeWidth={1.5}
                aria-hidden="true"
              />
            {:else}
              <Circle
                data-testid="library-selection-unchecked"
                size={20}
                strokeWidth={1.5}
                aria-hidden="true"
              />
            {/if}
          </span>
        </button>
      {/if}

      {#if isAudio}
        <div class="flex h-full w-full items-center justify-center bg-surface text-text-muted">
          <AudioLines size={48} strokeWidth={1.5} aria-hidden="true" />
        </div>
      {:else}
        <Media
          media={item.media}
          alt={assetLabel(item, '')}
          sizes="(max-width: 768px) 50vw, 25vw"
          preload="none"
          class="pointer-events-none h-full w-full object-cover transition-transform group-hover:scale-105"
        />
      {/if}

      <!-- Provenance badge -->
      <div class="absolute left-1/2 top-0 z-10 flex h-11 -translate-x-1/2 items-center">
        <div
          data-testid="library-provenance-badge"
          class="flex items-center gap-1 rounded-md bg-black/50 px-1.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm"
        >
          {#if isVideo}
            <Video
              data-testid="library-media-icon-video"
              size={11}
              strokeWidth={2.25}
              aria-hidden="true"
              class="shrink-0"
            />
          {:else if isAudio}
            <AudioLines
              data-testid="library-media-icon-audio"
              size={11}
              strokeWidth={2.25}
              aria-hidden="true"
              class="shrink-0"
            />
          {:else}
            <ImageIcon
              data-testid="library-media-icon-image"
              size={11}
              strokeWidth={2.25}
              aria-hidden="true"
              class="shrink-0"
            />
          {/if}
          <span
            >{item.source === 'upload'
              ? m.library_badge_uploaded()
              : m.library_badge_generated()}</span
          >
        </div>
      </div>

      {#if item.held}
        <div
          data-testid="library-held-badge"
          class="absolute left-2 top-12 z-10 flex max-w-[calc(100%-1rem)] items-center gap-1 rounded-md bg-black/60 px-1.5 py-1 text-[10px] font-semibold text-white backdrop-blur-sm"
        >
          <Pin size={11} aria-hidden="true" />
          <span class="truncate">{m.library_held_badge()}</span>
        </div>
      {/if}

      <!-- Favorite toggle -->
      {#if item.available_actions.includes('favorite')}
        <button
          type="button"
          onclick={(e) => {
            e.stopPropagation();
            toggleFavorite();
          }}
          class="absolute right-0 top-0 z-10 flex h-11 w-11 items-center justify-center rounded-full text-white transition-colors"
          aria-label={item.is_favorite
            ? m.library_action_unfavorite()
            : m.library_action_favorite()}
          aria-pressed={item.is_favorite}
        >
          <span
            data-testid="library-favorite-icon"
            class="flex h-7 w-7 items-center justify-center rounded-full bg-black/50 backdrop-blur-sm transition-colors hover:bg-black/70"
          >
            <Heart size={13} fill={item.is_favorite ? 'currentColor' : 'none'} />
          </span>
        </button>
      {/if}

      <!-- Video duration chip -->
      {#if (isVideo || isAudio) && item.duration_ms}
        <div
          class="absolute bottom-7 right-2 rounded-md bg-black/50 px-1.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm"
        >
          {formatCountdown(item.duration_ms)}
        </div>
      {/if}

      <!-- Bottom-left indicators: stack count + expiring-soon, stacked vertically -->
      <div class="absolute bottom-7 left-2 flex flex-col items-start gap-1">
        {#if item.output_count && item.output_count > 1}
          <div
            class="flex items-center gap-1 rounded-md bg-black/50 px-1.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm"
          >
            <Layers size={10} />
            ×{item.output_count}
          </div>
        {/if}
        {#if isExpiringSoon}
          <div
            class="rounded-md bg-warning/80 px-1.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm"
          >
            {m.library_expires_soon()}
          </div>
        {/if}
      </div>

      <!-- Overflow menu button (desktop only — right-click on the card opens the same menu) -->
      {#if menuItems.length > 0}
        <button
          type="button"
          onclick={(e) => {
            e.stopPropagation();
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            contextMenu?.openAt(rect.left, rect.bottom, e.currentTarget as HTMLElement);
          }}
          class="absolute bottom-7 right-2 hidden h-7 w-7 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm transition-colors hover:bg-black/70 md:flex {(isVideo ||
            isAudio) &&
          item.duration_ms
            ? 'right-11'
            : ''}"
          aria-label={m.library_more_actions()}
        >
          <EllipsisVertical size={13} />
        </button>
      {/if}

      <!-- Bottom metadata strip -->
      <div
        class="absolute inset-x-0 bottom-0 flex items-center justify-between border-t border-border/50 bg-bg/70 px-2 py-1 backdrop-blur-sm"
      >
        <span class="truncate text-[11px] text-text-dim">{timeAgo(item.created_at)}</span>
      </div>
      {#if bulkError}
        <span class="sr-only">{m.library_bulk_error()}</span>
      {/if}
    </div>
  </SwipeToDelete>
</ContextMenu>
