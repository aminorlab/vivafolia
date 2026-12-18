// One listing: GET it (with its "Before you publish" list and possible duplicates), PUT changes to it,
// DELETE a draft. Every change is written to the audit log in the same transaction.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { badBody, failure, readObject } from '../../../../lib/admin/api';
import { purgeAfterChange } from '../../../../lib/admin/purge-route';
import { deleteDraft, readListing, saveListing } from '../../../../lib/admin/listing-service';

export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
  const result = await readListing(env.DB, params.id ?? '');
  if (!result.ok) return failure(result);
  return Response.json(result);
};

/** Body: the fields that changed, plus optional `if_updated_at` (the value you last saw) to catch two people editing. */
export const PUT: APIRoute = async ({ params, request, locals }) => {
  const admin = locals.admin;
  if (!admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const body = await readObject(request);
  if (!body) return badBody();
  const { if_updated_at, ...patch } = body;
  const result = await saveListing(env.DB, admin.email, params.id ?? '', patch, {
    ifUpdatedAt: typeof if_updated_at === 'string' ? if_updated_at : undefined,
  });
  if (!result.ok) return failure(result);
  // A change to a listing that is on the site clears the cached pages that show it.
  return Response.json({ ...result, purge: await purgeAfterChange(request, result.id) });
};

export const DELETE: APIRoute = async ({ params, locals }) => {
  const admin = locals.admin;
  if (!admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const result = await deleteDraft(env.DB, admin.email, params.id ?? '');
  if (!result.ok) return failure(result);
  return Response.json(result);
};
