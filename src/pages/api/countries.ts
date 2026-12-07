import { env } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { json } from '../../lib/api';
import { listLiveCountries } from '../../lib/db/countries';

// GET /api/countries: live countries only, in picker order, with intro and photo details.
export const GET: APIRoute = async () => {
  const countries = await listLiveCountries(env.DB);
  return json({ count: countries.length, countries });
};
