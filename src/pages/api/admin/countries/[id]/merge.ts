// POST /api/admin/countries/:id/merge  { from, to }: rewrites one spelling of a city to another on this country's
// listings, and logs it.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { badBody, failure, readObject } from '../../../../../lib/admin/api';
import { purgeCountry } from '../../../../../lib/admin/country-purge';
import { mergeCity } from '../../../../../lib/admin/country-service';

export const prerender = false;

export const POST: APIRoute = async ({ params, request, locals }) => {
  if (!locals.admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const body = await readObject(request);
  if (!body || typeof body.from !== 'string' || typeof body.to !== 'string') return badBody();
  const result = await mergeCity(env.DB, locals.admin.email, params.id ?? '', body.from, body.to);
  if (!result.ok) return failure(result);
  return Response.json({ ...result, purge: await purgeCountry(env.DB, request, params.id ?? '') });
};
