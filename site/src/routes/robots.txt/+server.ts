import { site } from '$lib/config';

export const prerender = true;

export const GET = () =>
  new Response(site.indexable ? 'User-agent: *\nAllow: /\n' : 'User-agent: *\nDisallow: /\n', {
    headers: { 'Content-Type': 'text/plain' },
  });
