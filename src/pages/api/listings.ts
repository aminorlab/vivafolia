import { env } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { z } from 'zod';
import { badRequest, json } from '../../lib/api';
import { listPublicListings } from '../../lib/db/listings';

// Query-string rules. An empty value ("?country=") counts as "not given".
const empty = (v: unknown) => (v === '' ? undefined : v);
const text = z.preprocess(empty, z.string().trim().min(1).max(80).optional());
const Query = z.object({
  country: text,
  place: text,
  month: z.preprocess(empty, z.coerce.number().int().min(1).max(12).optional()),
  category: text,
  kind: z.preprocess(empty, z.enum(['festival', 'event']).optional()),
  festival: text,
});

// GET /api/listings?country=&place=&month=&category=&kind=&festival=  (ADMIN.md, Public API)
export const GET: APIRoute = async ({ url }) => {
  const parsed = Query.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) {
    return badRequest(
      parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
    );
  }
  const listings = await listPublicListings(env.DB, parsed.data);
  return json({ count: listings.length, listings });
};
