import { beforeNavigate, goto } from '$app/navigation';

export type ResumeNavigation = () => void;

/** Hold navigation away from a component with unsaved work, and let the UI decide. */
export function guardUnsavedChanges(options: {
  isDirty: () => boolean;
  onBlocked: (resume: ResumeNavigation) => void;
}): void {
  let leaving = false;

  beforeNavigate((navigation) => {
    if (leaving || !options.isDirty()) return;
    // App-initiated navigation (sign-out, session expiry) must never be trapped by a form.
    if (navigation.type === 'goto') return;

    navigation.cancel();
    // Closing or reloading the tab: cancel() makes the browser show its own prompt.
    if (navigation.type === 'leave' || !navigation.to) return;

    const target = navigation.to.url;
    const delta = navigation.type === 'popstate' ? navigation.delta : undefined;
    options.onBlocked(() => {
      leaving = true;
      if (delta) history.go(delta);
      else if (navigation.willUnload) window.location.assign(target);
      else void goto(target);
    });
  });
}
