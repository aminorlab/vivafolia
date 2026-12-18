// POST /api/admin/listings/:id/restore: Bring an archived listing back as a draft.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { failure } from '../../../../../lib/admin/api';
import { restoreListing } from '../../../../../lib/admin/listing-service';

export const prerender = false;

export const POST: APIRoute = async ({ params, locals }) => {
  const admin = locals.admin;
  if (!admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const result = await restoreListing(env.DB, admin.email, params.id ?? '');
  if (!result.ok) return failure(result);
  return Response.json(result);
};
