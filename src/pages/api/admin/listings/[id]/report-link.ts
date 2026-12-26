// POST /api/admin/listings/:id/report-link: a private organiser report link (/r/{token}) that lasts 30 days.
// Pressing "Copy report link" twice in a day gives the same link back. Draft and archived listings have no report.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { reportLinkFor } from '../../../../../lib/report';

export const prerender = false;

export const POST: APIRoute = async ({ params, request, locals }) => {
  const admin = locals.admin;
  if (!admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const link = await reportLinkFor(env.DB, params.id ?? '', admin.email);
  if (link === 'missing')
    return Response.json({ error: 'That listing doesn’t exist.' }, { status: 404 });
  if (link === 'unpublished')
    return Response.json(
      { error: 'The report shows the live listing. Publish it first, then copy the link.' },
      { status: 409 },
    );
  const path = `/r/${link.token}`;
  return Response.json({
    path,
    url: new URL(path, request.url).href,
    expires_at: link.expires_at,
  });
};
