import { describe, expect, it } from 'vitest';
import { readSiteConfig } from './siteConfig';

const env = {
  PUBLIC_DEPLOY_ENV: 'production',
  PUBLIC_APP_ORIGIN: 'https://studio.synthara.app',
};

describe('readSiteConfig', () => {
  it('links to the app of its own environment', () => {
    expect(readSiteConfig(env)).toMatchObject({
      indexable: true,
      app: { register: 'https://studio.synthara.app/register' },
    });
    expect(readSiteConfig({ ...env, PUBLIC_DEPLOY_ENV: 'staging' }).indexable).toBe(false);
  });

  it.each([
    ['an unknown environment', { PUBLIC_DEPLOY_ENV: '' }],
    ['a missing app origin', { PUBLIC_APP_ORIGIN: '' }],
    ['a trailing slash', { PUBLIC_APP_ORIGIN: 'https://studio.synthara.app/' }],
    ['the landing page itself', { PUBLIC_APP_ORIGIN: 'https://synthara.app' }],
    ['http in production', { PUBLIC_APP_ORIGIN: 'http://studio.synthara.app' }],
  ])('refuses %s', (_name, change) => {
    expect(() => readSiteConfig({ ...env, ...change })).toThrow();
  });
});
