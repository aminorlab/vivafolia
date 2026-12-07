import { env } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { ROBOTS_PRELAUNCH, robotsTxt } from '../lib/sitemap';

export const prerender = false;

// While PRELAUNCH is true every crawler is kept out; when it turns false this serves the real file by itself.
export const GET: APIRoute = () => {
  const prelaunch = env.PRELAUNCH === 'true';
  return new Response(prelaunch ? ROBOTS_PRELAUNCH : robotsTxt(), {
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': prelaunch ? 'no-store' : 'public, s-maxage=300',
    },
  });
};
