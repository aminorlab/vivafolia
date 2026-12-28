import { env } from 'cloudflare:workers';
import type { APIRoute } from 'astro';

export const prerender = false;

// The IndexNow key as plain text, so search engines can check that the pings come from the site's owner.
// Not there until a key is set (and, like every public page, after launch).
export const GET: APIRoute = () => {
  const key = env.INDEXNOW_KEY;
  if (!key) return new Response(null, { status: 404 });
  return new Response(key, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
};
