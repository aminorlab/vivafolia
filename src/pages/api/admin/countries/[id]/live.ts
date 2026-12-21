// POST /api/admin/countries/:id/live  { live: true | false }: the Live switch. Going live needs "Ready to be live".
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { badBody, failure, readObject } from '../../../../../lib/admin/api';
import { purgeCountry } from '../../../../../lib/admin/country-purge';
import { setCountryLive } from '../../../../../lib/admin/country-service';

export const prerender = false;

export const POST: APIRoute = async ({ params, request, locals }) => {
  if (!locals.admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const body = await readObject(request);
  if (!body || typeof body.live !== 'boolean') return badBody();
  const result = await setCountryLive(env.DB, locals.admin.email, params.id ?? '', body.live);
  if (!result.ok) return failure(result);
  return Response.json({ ...result, purge: await purgeCountry(env.DB, request, params.id ?? '') });
};
