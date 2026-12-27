// GET /img/<key>: a stored picture. Every upload gets a new name, so a picture never changes under its address and can
// be cached for good.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { KEY_PATTERN, PAGE_KEY_PATTERN } from '../../lib/admin/images';

export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
  const key = params.key ?? '';
  if (!KEY_PATTERN.test(key) && !PAGE_KEY_PATTERN.test(key))
    return new Response('Not found', { status: 404 });
  const object = await env.IMAGES.get(key);
  if (!object) return new Response('Not found', { status: 404 });
  return new Response(object.body, {
    headers: {
      'Content-Type': 'image/webp',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
};
