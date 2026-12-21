// POST /api/admin/listings/:id/checked: "Checked today" for a listing's primary source.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { failure } from '../../../../../lib/admin/api';
import { markChecked } from '../../../../../lib/admin/freshness';
import { purgeAfterChange } from '../../../../../lib/admin/purge-route';

export const prerender = false;

export const POST: APIRoute = async ({ params, request, locals }) => {
  const admin = locals.admin;
  if (!admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const result = await markChecked(env.DB, admin.email, params.id ?? '');
  if (!result.ok) return failure(result);
  // The page shows "checked {date}", so a published listing's cached copy is cleared.
  return Response.json({ ...result, purge: await purgeAfterChange(request, result.id) });
};
