// POST /api/admin/audit/undo/:id: puts one listing change back and logs that as a new entry.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { unsafeRequest } from '../../../../../lib/admin/api';
import { undoChange } from '../../../../../lib/admin/audit-log';
import { purgeAfterChange } from '../../../../../lib/admin/purge-route';

export const prerender = false;

export const POST: APIRoute = async ({ params, request, locals }) => {
  const admin = locals.admin;
  if (!admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const blocked = unsafeRequest(request);
  if (blocked) return Response.json({ error: blocked.message }, { status: blocked.status });
  const id = Number(params.id);
  if (!Number.isInteger(id)) return Response.json({ error: 'Unknown entry.' }, { status: 400 });
  const result = await undoChange(env.DB, admin.email, id);
  if (!result.ok) return Response.json({ error: result.message }, { status: result.status });
  if (result.listing) await purgeAfterChange(request, result.id);
  return Response.json({ ok: true, listing: result.id });
};
