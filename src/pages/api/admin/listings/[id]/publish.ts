// POST /api/admin/listings/:id/publish: Publish a draft once every item in Before you publish is done. 422 lists what is left, by field.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { failure, readObject } from '../../../../../lib/admin/api';
import { purgeAfterChange } from '../../../../../lib/admin/purge-route';
import { publishListing } from '../../../../../lib/admin/listing-service';

export const prerender = false;

export const POST: APIRoute = async ({ params, request, locals }) => {
  const admin = locals.admin;
  if (!admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const body = (await readObject(request)) ?? {};
  const ifUpdatedAt = typeof body.if_updated_at === 'string' ? body.if_updated_at : undefined;
  const result = await publishListing(env.DB, admin.email, params.id ?? '', { ifUpdatedAt });
  if (!result.ok) return failure(result);
  return Response.json({ ...result, purge: await purgeAfterChange(request, result.id) });
};
