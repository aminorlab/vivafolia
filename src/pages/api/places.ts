import { env } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { badRequest, json } from '../../lib/api';
import { listPlaces } from '../../lib/db/listings';

// GET /api/places?country=: cities and regions with something coming up, busiest first.
export const GET: APIRoute = async ({ url }) => {
  const country = url.searchParams.get('country') || undefined;
  if (country && country.length > 40) return badRequest('country: too long');
  const places = await listPlaces(env.DB, country);
  return json({ count: places.length, places });
};
