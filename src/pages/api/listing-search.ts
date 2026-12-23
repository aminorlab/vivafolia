// GET /api/listing-search?q=: the pick-a-listing box on /contact, for a fix, claim or removal that did not arrive
// from a listing page. Public listings only; nothing private is in the answer.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { json } from '../../lib/api';
import { searchListings } from '../../lib/db/contact';

export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const q = (url.searchParams.get('q') ?? '').slice(0, 80);
  return json({ listings: await searchListings(env.DB, q) });
};
