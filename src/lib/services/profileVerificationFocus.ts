import { fetchCurrentUserProfile } from '$lib/api/user';
import { getCurrentUser, setUser } from '$lib/stores/auth';

let subscriberCount = 0;
let focusHandlerAttached = false;
let refreshFlight: Promise<void> | null = null;
let refreshAgain = false;

async function refreshUnverifiedProfile(): Promise<void> {
  const userId = getCurrentUser()?.id;
  if (!userId) return;
  if (refreshFlight !== null) {
    refreshAgain = true;
    return refreshFlight;
  }

  refreshFlight = (async () => {
    try {
      const profile = await fetchCurrentUserProfile();
      if (getCurrentUser()?.id === userId) setUser(profile);
    } catch {
      // Focus refresh is best-effort; the profile and banner remain usable on failure.
    }
  })();

  try {
    await refreshFlight;
  } finally {
    refreshFlight = null;
    if (refreshAgain) {
      refreshAgain = false;
      if (getCurrentUser()?.email_verified === false) void refreshUnverifiedProfile();
    }
  }
}

function handleFocus(): void {
  if (getCurrentUser()?.email_verified === false) void refreshUnverifiedProfile();
}

/** Share one focus listener and one in-flight profile refresh across the profile and banner. */
export function startProfileVerificationFocusRefresh(): () => void {
  if (typeof window === 'undefined') return () => {};
  subscriberCount += 1;
  if (!focusHandlerAttached) {
    window.addEventListener('focus', handleFocus);
    focusHandlerAttached = true;
  }

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    subscriberCount = Math.max(0, subscriberCount - 1);
    if (subscriberCount === 0 && focusHandlerAttached) {
      window.removeEventListener('focus', handleFocus);
      focusHandlerAttached = false;
    }
  };
}

/** Refresh after an explicit resend action through the same deduplicated profile flow. */
export function refreshProfileVerification(): Promise<void> {
  return refreshUnverifiedProfile();
}
