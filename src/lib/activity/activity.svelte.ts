import { browser } from '$app/environment';
import { derived, get, writable } from 'svelte/store';
import { currentUser } from '$lib/stores/auth';
import {
  ACTIVITY_STORAGE_PREFIX,
  activityStore,
  subscribeActivityChanges,
  type ActivityEntry,
} from './activityStore';

interface ActivityView {
  userId: string | null;
  entries: ActivityEntry[];
}

const view = writable<ActivityView>({ userId: null, entries: [] });
let activeUserId: string | null = null;

function refreshActivity(userId = activeUserId): void {
  if (!userId) {
    view.set({ userId: null, entries: [] });
    return;
  }
  view.set({ userId, entries: activityStore.list(userId) });
}

subscribeActivityChanges((userId) => {
  if (userId === activeUserId) refreshActivity(userId);
});

export const activityEntries = derived(view, ($view) => $view.entries);
export const activityUnreadCount = derived(activityEntries, (entries) =>
  entries.reduce((count, entry) => count + (entry.read ? 0 : 1), 0),
);

currentUser.subscribe((user) => {
  activeUserId = user?.id ?? null;
  refreshActivity(activeUserId);
});

if (browser) {
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key.startsWith(ACTIVITY_STORAGE_PREFIX)) {
      const currentId = get(currentUser)?.id ?? null;
      if (currentId) refreshActivity(currentId);
    }
  });
}

export function markActivityRead(userId: string): void {
  activityStore.markAllRead(userId);
}

export function clearActivity(userId: string): void {
  activityStore.clear(userId);
}
