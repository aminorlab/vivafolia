// GET /api/admin/inbox/early.csv: the early-access list for an announcement. Only people who agreed to be emailed and
// have not left the list.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { earlyCsv } from '../../../../lib/admin/inbox';

export const prerender = false;

export const GET: APIRoute = async ({ locals }) => {
  if (!locals.admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const today = new Date().toISOString().slice(0, 10);
  return new Response(await earlyCsv(env.DB), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="vivafolia-early-access-${today}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
};
