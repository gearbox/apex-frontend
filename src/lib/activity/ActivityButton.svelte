<script lang="ts">
  import { Bell } from '@lucide/svelte';
  import { currentUser } from '$lib/stores/auth';
  import {
    activityEntries,
    activityUnreadCount,
    clearActivity,
    markActivityRead,
  } from './activity.svelte';
  import ActivitySheet from './ActivitySheet.svelte';
  import * as m from '$paraglide/messages';

  let open = $state(false);

  function showActivity(): void {
    open = true;
    if ($currentUser?.id) markActivityRead($currentUser.id);
  }

  function clear(): void {
    if ($currentUser?.id) clearActivity($currentUser.id);
  }
</script>

<button
  type="button"
  class="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border text-text-muted transition hover:bg-surface-hover hover:text-text"
  aria-label={m.activity_unread_aria({ count: String($activityUnreadCount) })}
  onclick={showActivity}
>
  <Bell size={18} aria-hidden="true" />
  {#if $activityUnreadCount > 0}
    <span
      class="absolute -right-1 -top-1 inline-flex min-h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold leading-none text-bg"
      aria-hidden="true"
    >
      {$activityUnreadCount > 99 ? '99+' : $activityUnreadCount}
    </span>
  {/if}
</button>

{#if open}
  <ActivitySheet entries={$activityEntries} onclose={() => (open = false)} onclear={clear} />
{/if}
