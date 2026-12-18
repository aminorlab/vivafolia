// GET /api/admin/places?country=th: the cities and regions other listings use, with counts, so the editor can
// suggest an existing spelling instead of creating a near-duplicate (ADMIN.md, Where).
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { placeCounts } from '../../../lib/admin/editor-data';

export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const country = (url.searchParams.get('country') ?? '').toLowerCase();
  if (!/^[a-z]{2}$/.test(country))
    return Response.json({ error: 'Choose a country.' }, { status: 400 });
  const [cities, regions] = await Promise.all([
    placeCounts(env.DB, country, 'locality'),
    placeCounts(env.DB, country, 'admin_area'),
  ]);
  return Response.json({ cities, regions });
};
