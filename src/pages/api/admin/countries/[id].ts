// PUT /api/admin/countries/:id: saves the fields that changed (name, page address, region, time zone, intro, photo,
// the Coming soon switch). Written to the audit log in the same transaction.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { badBody, failure, readObject } from '../../../../lib/admin/api';
import { purgeCountry } from '../../../../lib/admin/country-purge';
import { saveCountry } from '../../../../lib/admin/country-service';

export const prerender = false;

export const PUT: APIRoute = async ({ params, request, locals }) => {
  if (!locals.admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const body = await readObject(request);
  if (!body) return badBody();
  const result = await saveCountry(env.DB, locals.admin.email, params.id ?? '', body);
  if (!result.ok) return failure(result);
  return Response.json({ ...result, purge: await purgeCountry(env.DB, request, params.id ?? '') });
};
