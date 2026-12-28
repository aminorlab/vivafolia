// POST /api/admin/settings/team {action: 'invite', email, role} | {action: 'remove', email} (owner only)
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { readObject, unsafeRequest } from '../../../../lib/admin/api';
import { inviteMember, loadTeam, removeMember } from '../../../../lib/admin/settings';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
  const admin = locals.admin;
  if (!admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  if (admin.role !== 'owner')
    return Response.json({ error: 'Only the owner can change Settings.' }, { status: 403 });
  const blocked = unsafeRequest(request);
  if (blocked) return Response.json({ error: blocked.message }, { status: blocked.status });
  const body = await readObject(request);
  if (!body) return Response.json({ error: 'Send a JSON object.' }, { status: 400 });
  const email = String(body.email ?? '');
  const result =
    body.action === 'invite'
      ? await inviteMember(env.DB, admin.email, email, String(body.role ?? ''))
      : body.action === 'remove'
        ? await removeMember(env.DB, admin.email, email)
        : null;
  if (!result) return Response.json({ error: 'Unknown action.' }, { status: 400 });
  if (!result.ok) return Response.json({ error: result.message }, { status: result.status });
  return Response.json({ team: await loadTeam(env.DB) });
};
