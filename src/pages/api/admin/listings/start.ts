// POST /api/admin/listings/start: step 1 of New listing. Body: { url?: string, kind?: 'festival'|'event', country_id?: string }. With a url it checks the link
// (https, and not used by another listing); without one ("Start blank") it makes an empty draft.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { badBody, failure, readObject } from '../../../../lib/admin/api';
import { startListing } from '../../../../lib/admin/listing-service';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
  const admin = locals.admin;
  if (!admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const body = await readObject(request);
  if (!body) return badBody();
  const url = typeof body.url === 'string' ? body.url : null;
  const result = await startListing(env.DB, admin.email, url, new Date(), {
    kind: body.kind,
    country_id: body.country_id,
  });
  if (!result.ok) return failure(result);
  return Response.json(result, { status: 201 });
};
