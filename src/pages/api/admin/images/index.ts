// POST /api/admin/images?scope=listings|countries|pages&owner=<id>: stores one picture the browser has already resized and
// converted to WebP. The body is the file itself. Returns the key and size to put on the listing or country.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { MAX_BYTES, storePicture, type ImageScope } from '../../../../lib/admin/images';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals, url }) => {
  if (!locals.admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const scope = url.searchParams.get('scope');
  if (scope !== 'listings' && scope !== 'countries' && scope !== 'pages') {
    return Response.json({ error: 'Say where the picture goes.' }, { status: 400 });
  }
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_BYTES) {
    return Response.json({ error: 'That picture is over 10 MB.' }, { status: 422 });
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  const stored = await storePicture(
    env.IMAGES,
    scope as ImageScope,
    url.searchParams.get('owner') ?? '',
    bytes,
  );
  if (!stored.ok) return Response.json({ error: stored.message }, { status: 422 });
  return Response.json(stored);
};
