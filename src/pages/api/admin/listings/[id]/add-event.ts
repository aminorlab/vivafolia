// POST /api/admin/listings/:id/add-event: a new draft event during this festival, with its country and place filled in.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { failure } from '../../../../../lib/admin/api';
import { addEventDuring } from '../../../../../lib/admin/festival-events';

export const prerender = false;

export const POST: APIRoute = async ({ params, locals }) => {
  const admin = locals.admin;
  if (!admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const result = await addEventDuring(env.DB, admin.email, params.id ?? '');
  if (!result.ok) return failure(result);
  return Response.json(result, { status: 201 });
};
