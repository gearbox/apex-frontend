/** Deployment values. Both variables are required: a page with a dead main button must not build. */
export interface SiteConfig {
  readonly indexable: boolean;
  readonly origin: string;
  readonly app: Readonly<Record<'register' | 'login' | 'terms' | 'privacy', string>>;
}

export interface SiteEnv {
  readonly PUBLIC_DEPLOY_ENV: string;
  readonly PUBLIC_APP_ORIGIN: string;
}

const ORIGIN = 'https://synthara.app';

export function readSiteConfig(env: SiteEnv): SiteConfig {
  const { PUBLIC_DEPLOY_ENV: deploy, PUBLIC_APP_ORIGIN: app } = env;
  if (deploy !== 'production' && deploy !== 'staging')
    throw new Error(`PUBLIC_DEPLOY_ENV must be production or staging, got "${deploy}"`);
  if (!URL.canParse(app) || new URL(app).origin !== app)
    throw new Error(`PUBLIC_APP_ORIGIN must be an origin without a path, got "${app}"`);
  if (app === ORIGIN) throw new Error('PUBLIC_APP_ORIGIN points at the landing page itself');
  if (deploy === 'production' && !app.startsWith('https://'))
    throw new Error('PUBLIC_APP_ORIGIN must use https in production');
  return {
    indexable: deploy === 'production',
    origin: ORIGIN,
    app: {
      register: `${app}/register`,
      login: `${app}/login`,
      terms: `${app}/terms`,
      privacy: `${app}/privacy`,
    },
  };
}
