// POST /api/admin/listings/:id/carry-over: carry last edition's events over to this festival edition.
// Body: { event_ids: ["..."] } for some, or {} for all that are ready.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { badBody, failure, readObject } from '../../../../../lib/admin/api';
import { carryOver } from '../../../../../lib/admin/festival-events';

export const prerender = false;

export const POST: APIRoute = async ({ params, request, locals }) => {
  const admin = locals.admin;
  if (!admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const body = await readObject(request);
  if (!body) return badBody();
  const raw = body.event_ids;
  const ids =
    Array.isArray(raw) && raw.every((x) => typeof x === 'string') ? (raw as string[]) : null;
  if (raw !== undefined && ids === null) {
    return Response.json({ error: 'event_ids must be a list of listing ids.' }, { status: 400 });
  }
  const result = await carryOver(env.DB, admin.email, params.id ?? '', ids);
  if (!result.ok) return failure(result);
  return Response.json(result);
};
