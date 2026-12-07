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
  reopenSource: 'suno' | 'generate' | 'fill' | null;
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
let reopenTarget: { path: string; source: 'suno' | 'generate' | 'fill' } | null = null;

function reopenSourceFor(value: string | null): 'suno' | 'generate' | 'fill' | null {
  switch (value) {
    case 'add':
      return 'suno';
    case 'generate':
      return 'generate';
    case 'fill':
      return 'fill';
    default:
      return null;
  }
}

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
  const reopenSource = reopenSourceFor(search.get('suno'));
  captured = outcome ? { outcome, path: loc.pathname, reopenSource } : null;
  reopenTarget = outcome && reopenSource ? { path: loc.pathname, source: reopenSource } : null;
  search.delete('suno');
  const rest = search.toString();
  h.replaceState(h.state, '', loc.pathname + (rest ? `?${rest}` : ''));
}

export function takeSunoReturn(): SunoReturn | null {
  const result = captured;
  captured = null;
  return result;
}

export function takeSunoReopen(path: string): 'suno' | 'generate' | 'fill' | null {
  if (reopenTarget?.path !== path) return null;
  const source = reopenTarget.source;
  reopenTarget = null;
  return source;
}

export function clearSunoReturn(): void {
  captured = null;
  reopenTarget = null;
}
