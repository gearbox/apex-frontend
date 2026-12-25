import { onMount, untrack } from 'svelte';
import { beforeNavigate, goto } from '$app/navigation';
import { currentUser, getAuthFailureReason } from '$lib/stores/auth';

const AUTOSAVE_DELAY_MS = 400;

interface DraftAutosaveOptions {
  /** Changes with every edit; falsy while there is nothing to keep. */
  revision: () => unknown;
  /** Whether the device must keep a copy of what is on screen. */
  needsLocalCopy: () => boolean;
  /** Write the copy, or remove it when none is needed. */
  persist: () => void;
  store: { readonly available: boolean };
  /** True while a stored draft is on offer: it must not be overwritten. */
  held?: () => boolean;
}

/**
 * Keeps an editor's unsaved work on the device: after a pause in the edits, when the app is hidden or
 * closed, before a navigation, and when a session dies on its own. While the device refuses to keep
 * it, leaving asks first (`pendingLeave`). Call it while the component initializes.
 */
export class DraftAutosave {
  storageAvailable = $state(false);
  pendingLeave = $state<URL | null>(null);
  private timer: ReturnType<typeof setTimeout> | undefined;
  private leaving = false;

  constructor(private readonly options: DraftAutosaveOptions) {
    this.storageAvailable = options.store.available;

    $effect(() => {
      if (!options.revision() || options.held?.()) return;
      if (!options.needsLocalCopy()) {
        untrack(() => this.persistNow());
        return;
      }
      this.timer = setTimeout(() => this.persistNow(), AUTOSAVE_DELAY_MS);
      return () => this.cancel();
    });

    onMount(() => {
      const flush = () => this.flush();
      // iOS can suspend or kill a backgrounded PWA without any navigation event.
      const flushWhenHidden = () => {
        if (document.visibilityState === 'hidden') flush();
      };
      document.addEventListener('visibilitychange', flushWhenHidden);
      window.addEventListener('pagehide', flush);
      // The page unmounts the editor as soon as the user is cleared, before any navigation hook.
      // A session that died on its own keeps the last edits. Sign-out and account deletion record
      // no such reason, so the drafts they clear are not written back.
      const stopWatchingUser = currentUser.subscribe((user) => {
        const reason = getAuthFailureReason();
        if (!user && reason !== null && reason !== 'network') flush();
      });
      return () => {
        document.removeEventListener('visibilitychange', flushWhenHidden);
        window.removeEventListener('pagehide', flush);
        stopWatchingUser();
      };
    });

    beforeNavigate((navigation) => {
      if (this.leaving) return;
      if (options.needsLocalCopy() || this.timer !== undefined) this.persistNow();
      if (this.storageAvailable || !options.needsLocalCopy()) return;
      navigation.cancel();
      // A closing tab cannot show our sheet: cancelling makes the browser ask in its own dialog.
      if (navigation.type !== 'leave') this.pendingLeave = navigation.to?.url ?? null;
    });
  }

  persistNow(): void {
    this.cancel();
    if (this.options.held?.()) return;
    this.options.persist();
    this.storageAvailable = this.options.store.available;
  }

  stay(): void {
    this.pendingLeave = null;
  }

  leave(): void {
    const target = this.pendingLeave;
    if (!target) return;
    this.pendingLeave = null;
    this.leaving = true;
    void goto(target);
  }

  /** Writes what the pause still holds. An idle editor leaves storage alone, so hiding a clean tab
   *  cannot delete the draft another tab keeps for the same entity. */
  private flush(): void {
    if (this.timer !== undefined) this.persistNow();
  }

  private cancel(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }
}
