import { describe, expect, it, vi } from 'vitest';

vi.mock('$lib/api/oauthFragment', () => ({
  captureOAuthCallbackFragment: vi.fn(),
}));

vi.mock('$lib/integrations/sunoReturn', () => ({ captureSunoReturn: vi.fn() }));

import { captureOAuthCallbackFragment } from '$lib/api/oauthFragment';
import { captureSunoReturn } from '$lib/integrations/sunoReturn';
import { init } from './hooks.client';

describe('client init', () => {
  it('R0-c: captures the OAuth callback fragment before routing starts', () => {
    init();
    expect(captureOAuthCallbackFragment).toHaveBeenCalledOnce();
    expect(captureSunoReturn).toHaveBeenCalledOnce();
    expect(vi.mocked(captureOAuthCallbackFragment).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(captureSunoReturn).mock.invocationCallOrder[0],
    );
  });
});
