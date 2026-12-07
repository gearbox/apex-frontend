import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  captureSunoReturn,
  clearSunoReturn,
  parseSunoFragment,
  takeSunoReopen,
  takeSunoReturn,
} from './sunoReturn';
import type { SunoReturn } from './sunoReturn';

afterEach(clearSunoReturn);

describe('Suno return fragment', () => {
  it.each([
    'access_denied',
    'suno_scope_denied',
    'invalid_state',
    'binding_mismatch',
    'account_inactive',
    'suno_unavailable',
    'internal_error',
  ])('maps %s', (code) => {
    expect(parseSunoFragment(`#suno_error=${code}`)).toEqual({ kind: 'error', code });
  });
  it('maps connected, denied generation, unknown errors and invalid values', () => {
    expect(parseSunoFragment('#suno=connected')).toEqual({
      kind: 'connected',
      generateDenied: false,
    });
    expect(parseSunoFragment('#suno=connected&suno_generate=denied')).toEqual({
      kind: 'connected',
      generateDenied: true,
    });
    expect(parseSunoFragment('#suno_error=unexpected')).toEqual({
      kind: 'error',
      code: 'internal_error',
    });
    expect(parseSunoFragment('#suno=unexpected')).toBeNull();
  });
  it('strips the fragment and marker and reopens only once on the matching path', () => {
    const state = { index: 1 };
    const history = { state, replaceState: vi.fn() } as unknown as History;
    const location = {
      pathname: '/app/studio/p/tracks/t',
      search: '?foo=1&suno=add&bar=2',
      hash: '#suno=connected',
    } as Location;
    captureSunoReturn(location, history);
    expect(history.replaceState).toHaveBeenCalledWith(
      state,
      '',
      '/app/studio/p/tracks/t?foo=1&bar=2',
    );
    const captured: SunoReturn | null = takeSunoReturn();
    expect(captured).toEqual({
      outcome: { kind: 'connected', generateDenied: false },
      path: location.pathname,
      reopenSource: 'suno',
    });
    expect(takeSunoReturn()).toBeNull();
    expect(takeSunoReopen('/another')).toBeNull();
    expect(takeSunoReopen(location.pathname)).toBe('suno');
    expect(takeSunoReopen(location.pathname)).toBeNull();
  });
  it('reopens on the Generate tab once for ?suno=generate', () => {
    const history = { state: null, replaceState: vi.fn() } as unknown as History;
    const location = {
      pathname: '/app/studio/p/tracks/t',
      search: '?suno=generate',
      hash: '#suno=connected',
    } as Location;
    captureSunoReturn(location, history);
    expect(takeSunoReturn()?.reopenSource).toBe('generate');
    expect(takeSunoReopen(location.pathname)).toBe('generate');
    expect(takeSunoReopen(location.pathname)).toBeNull();
  });
  it('reopens the import fill disclosure once for ?suno=fill', () => {
    const history = { state: null, replaceState: vi.fn() } as unknown as History;
    const location = {
      pathname: '/app/studio/p/tracks/t/import',
      search: '?suno=fill',
      hash: '#suno=connected',
    } as Location;
    captureSunoReturn(location, history);
    expect(takeSunoReturn()?.reopenSource).toBe('fill');
    expect(takeSunoReopen(location.pathname)).toBe('fill');
    expect(takeSunoReopen(location.pathname)).toBeNull();
    expect(takeSunoReopen('/app/studio/p/tracks/t')).toBeNull();
  });
  it('strips prototype property markers without selecting a reopen source', () => {
    const history = { state: null, replaceState: vi.fn() } as unknown as History;
    const location = {
      pathname: '/app/studio/p/tracks/t',
      search: '?foo=1&suno=constructor',
      hash: '#suno=connected',
    } as Location;
    captureSunoReturn(location, history);
    expect(history.replaceState).toHaveBeenCalledWith(null, '', '/app/studio/p/tracks/t?foo=1');
    expect(takeSunoReturn()?.reopenSource).toBeNull();
    expect(takeSunoReopen(location.pathname)).toBeNull();
  });
  it('leaves OAuth and unrelated fragments alone but strips an invalid Suno value', () => {
    const history = { state: null, replaceState: vi.fn() } as unknown as History;
    captureSunoReturn(
      { pathname: '/auth/callback', search: '', hash: '#suno=connected' } as Location,
      history,
    );
    captureSunoReturn({ pathname: '/app', search: '', hash: '#other=x' } as Location, history);
    expect(history.replaceState).not.toHaveBeenCalled();
    captureSunoReturn(
      { pathname: '/app', search: '?suno=add', hash: '#suno=bad' } as Location,
      history,
    );
    expect(history.replaceState).toHaveBeenCalledWith(null, '', '/app');
    expect(takeSunoReturn()).toBeNull();
  });
});
