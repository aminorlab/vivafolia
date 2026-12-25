import { env } from 'cloudflare:workers';
import type { APIRoute } from 'astro';
import { recordEvent } from '../../stats/event';

export const prerender = false;

// POST /api/e  { t, listing_id?, value?, p?, src? }  (METRICS.md section 2, ADMIN.md)
// The browser sends this with navigator.sendBeacon, so the answer is never read: an event that is dropped
// (a robot, a prefetch, a team member, an unpublished listing) gets the same quiet 204 as one that is counted.
// Only a body that isn't an event at all gets a 400.
export const POST: APIRoute = async ({ request }) => {
  const quiet = { 'Cache-Control': 'no-store' };
  const verdict = await recordEvent(
    { request, db: env.DB, stats: env.STATS, countTeam: env.COUNT_TEAM === 'true' },
    (await request.text()).slice(0, 4096),
  ).catch(() => ({ kept: false, reason: 'error' }) as const);
  if (!verdict.kept && verdict.reason === 'malformed')
    return new Response(null, { status: 400, headers: quiet });
  return new Response(null, { status: 204, headers: quiet });
};
