// POST /api/admin/listings/:id/archive: Take a listing off the site but keep its history (removal requests).
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { failure } from '../../../../../lib/admin/api';
import { archiveListing } from '../../../../../lib/admin/listing-service';

export const prerender = false;

export const POST: APIRoute = async ({ params, locals }) => {
  const admin = locals.admin;
  if (!admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const result = await archiveListing(env.DB, admin.email, params.id ?? '');
  if (!result.ok) return failure(result);
  return Response.json(result);
};
