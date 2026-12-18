// POST /api/admin/listings: start a new draft. Needs a kind and a country; everything else can come later.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { badBody, failure, readObject } from '../../../../lib/admin/api';
import { createDraft } from '../../../../lib/admin/listing-service';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
  const admin = locals.admin;
  if (!admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const body = await readObject(request);
  if (!body) return badBody();
  const result = await createDraft(env.DB, admin.email, body);
  if (!result.ok) return failure(result);
  return Response.json(result, { status: 201 });
};
