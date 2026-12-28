// /api/admin/settings/replies (owner only):
//   GET  every saved reply, with any edits
//   PUT  {id, subject, body} to change one, or {id, reset: true} to go back to the original wording
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { readObject, unsafeRequest } from '../../../../lib/admin/api';
import { listReplies, saveReply } from '../../../../lib/admin/settings-email';

export const prerender = false;

const ownerOnly = (admin: App.Locals['admin']) =>
  !admin
    ? Response.json({ error: 'Sign in required.' }, { status: 401 })
    : admin.role !== 'owner'
      ? Response.json({ error: 'Only the owner can change Settings.' }, { status: 403 })
      : null;

export const GET: APIRoute = async ({ locals }) =>
  ownerOnly(locals.admin) ?? Response.json({ replies: await listReplies(env.DB) });

export const PUT: APIRoute = async ({ request, locals }) => {
  const denied = ownerOnly(locals.admin);
  if (denied) return denied;
  const blocked = unsafeRequest(request);
  if (blocked) return Response.json({ error: blocked.message }, { status: blocked.status });
  const body = await readObject(request);
  if (!body) return Response.json({ error: 'Send a JSON object.' }, { status: 400 });
  const result = await saveReply(
    env.DB,
    locals.admin!.email,
    String(body.id ?? ''),
    body.reset === true ? 'reset' : { subject: body.subject, body: body.body },
  );
  if (!result.ok) return Response.json({ error: result.message }, { status: result.status });
  return Response.json({ replies: await listReplies(env.DB) });
};
