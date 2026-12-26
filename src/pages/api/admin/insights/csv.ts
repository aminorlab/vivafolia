// GET /api/admin/insights/csv?range=30|90|365&country=xx: the Insights numbers as a spreadsheet.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { insightsCsv, isRange, loadInsights } from '../../../../lib/admin/insights';

export const prerender = false;

export const GET: APIRoute = async ({ url, locals }) => {
  if (!locals.admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const now = new Date();
  const range = isRange(url.searchParams.get('range'))
    ? (url.searchParams.get('range') as '30')
    : '30';
  const data = await loadInsights(env.DB, now, range, url.searchParams.get('country') || null);
  const name = `vivafolia-insights-${data.period.from}-to-${data.period.to}${data.country ? `-${data.country.id}` : ''}.csv`;
  return new Response(insightsCsv(data), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${name}"`,
      'Cache-Control': 'no-store',
    },
  });
};
