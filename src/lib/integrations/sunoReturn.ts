export type SunoLinkErrorCode =
  | 'access_denied'
  | 'suno_scope_denied'
  | 'invalid_state'
  | 'binding_mismatch'
  | 'account_inactive'
  | 'suno_unavailable'
  | 'internal_error';

export type SunoReturnOutcome =
  { kind: 'connected'; generateDenied: boolean } | { kind: 'error'; code: SunoLinkErrorCode };

export interface SunoReturn {
  outcome: SunoReturnOutcome;
  path: string;
  reopenAddAudio: boolean;
}

const errorCodes = new Set<SunoLinkErrorCode>([
  'access_denied',
  'suno_scope_denied',
  'invalid_state',
  'binding_mismatch',
  'account_inactive',
  'suno_unavailable',
  'internal_error',
]);
let captured: SunoReturn | null = null;
let reopenPath: string | null = null;

export function parseSunoFragment(hash: string): SunoReturnOutcome | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  if (params.has('suno_error')) {
    const code = params.get('suno_error');
    return {
      kind: 'error',
      code:
        code && errorCodes.has(code as SunoLinkErrorCode)
          ? (code as SunoLinkErrorCode)
          : 'internal_error',
    };
  }
  if (params.get('suno') === 'connected') {
    return { kind: 'connected', generateDenied: params.get('suno_generate') === 'denied' };
  }
  return null;
}

export function captureSunoReturn(
  loc: Location = window.location,
  h: History = window.history,
): void {
  if (loc.pathname === '/auth/callback' || !loc.hash) return;
  const fragment = new URLSearchParams(loc.hash.replace(/^#/, ''));
  if (!fragment.has('suno') && !fragment.has('suno_error')) return;
  const outcome = parseSunoFragment(loc.hash);
  const search = new URLSearchParams(loc.search);
  const reopenAddAudio = search.get('suno') === 'add';
  captured = outcome ? { outcome, path: loc.pathname, reopenAddAudio } : null;
  reopenPath = outcome && reopenAddAudio ? loc.pathname : null;
  search.delete('suno');
  const rest = search.toString();
  h.replaceState(h.state, '', loc.pathname + (rest ? `?${rest}` : ''));
}

export function takeSunoReturn(): SunoReturn | null {
  const result = captured;
  captured = null;
  return result;
}

export function takeSunoReopen(path: string): boolean {
  if (reopenPath !== path) return false;
  reopenPath = null;
  return true;
}

export function clearSunoReturn(): void {
  captured = null;
  reopenPath = null;
}
