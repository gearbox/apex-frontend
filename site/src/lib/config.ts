import { PUBLIC_APP_ORIGIN, PUBLIC_DEPLOY_ENV } from '$env/static/public';
import { readSiteConfig } from './siteConfig';

export const site = readSiteConfig({ PUBLIC_APP_ORIGIN, PUBLIC_DEPLOY_ENV });
