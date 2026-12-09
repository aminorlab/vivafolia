import { env } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { json } from '../../lib/api';
import { loadDestinations } from '../../lib/db/destinations';

// GET /api/destinations: what the header's destination picker offers (live countries with counts, and
// searchable cities and regions). Public data, cached for 5 minutes like the other endpoints.
export const GET: APIRoute = async () => json(await loadDestinations(env.DB));
