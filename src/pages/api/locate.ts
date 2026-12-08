import { env } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { z } from 'zod';
import borders from '../../data/borders.json';
import { countryAt } from '../../lib/geo';

export const prerender = false;

const Body = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});

const reply = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    // Never cached, and the answer says only the country: no coordinates are echoed back.
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

// POST /api/locate  { lat, lon }  ->  { country: 'japan' | null }
// The coordinates are read from the body (never the address, which servers log), matched to a live country
// and dropped. They are not stored, logged or passed to any other service (BRIEF.md §4, Location).
export const POST: APIRoute = async ({ request }) => {
  let parsed: z.ZodSafeParseResult<z.infer<typeof Body>>;
  try {
    parsed = Body.safeParse(await request.json());
  } catch {
    return reply({ error: 'Send JSON like {"lat":1.35,"lon":103.8}.' }, 400);
  }
  if (!parsed.success) return reply({ error: 'lat must be -90 to 90 and lon -180 to 180.' }, 400);

  const slug = countryAt(parsed.data.lat, parsed.data.lon, borders);
  if (!slug) return reply({ country: null });
  // Only live countries count: a hidden one (Taiwan before it opens) answers "nothing near you yet".
  const live = await env.DB.prepare('SELECT 1 AS ok FROM countries WHERE slug = ? AND is_live = 1')
    .bind(slug)
    .first();
  return reply({ country: live ? slug : null });
};
