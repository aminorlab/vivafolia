// GET /api/admin/audit/csv?q=&person=&period=&type=: the Audit log as a spreadsheet (the same filters as the screen).
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { auditCsv, queryFrom } from '../../../../lib/admin/audit-log';

export const prerender = false;

export const GET: APIRoute = async ({ url, locals }) => {
  if (!locals.admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const now = new Date();
  const csv = await auditCsv(env.DB, queryFrom(url.searchParams), now);
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="vivafolia-audit-log-${now.toISOString().slice(0, 10)}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
};
