import { env } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { getSitemapEntries } from '../lib/db/sitemap';
import { sitemapXml } from '../lib/sitemap';

export const prerender = false;

// Before launch there is no sitemap (404); once PRELAUNCH is off it appears by itself.
export const GET: APIRoute = async () => {
  if (env.PRELAUNCH === 'true') return new Response(null, { status: 404 });
  return new Response(sitemapXml(await getSitemapEntries(env.DB)), {
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': 'public, s-maxage=300',
    },
  });
};
