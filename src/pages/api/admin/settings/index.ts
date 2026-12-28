// /api/admin/settings (owner only):
//   GET  the numbers and switches, the categories, the team and how many listings need a re-check now
//   PUT  {values?: {key: number | boolean}, categories?: [{id, label}] in the order to show}
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { readObject, unsafeRequest } from '../../../../lib/admin/api';
import { dueCount } from '../../../../lib/admin/freshness';
import {
  loadCategories,
  loadSettings,
  loadTeam,
  saveSettings,
} from '../../../../lib/admin/settings';

export const prerender = false;

const ownerOnly = (admin: App.Locals['admin']) =>
  !admin
    ? Response.json({ error: 'Sign in required.' }, { status: 401 })
    : admin.role !== 'owner'
      ? Response.json({ error: 'Only the owner can change Settings.' }, { status: 403 })
      : null;

async function snapshot() {
  return {
    values: await loadSettings(env.DB),
    categories: (await loadCategories(env.DB)).map((c) => ({
      id: c.id,
      label: c.label,
      listings: c.listings,
    })),
    team: await loadTeam(env.DB),
    due: await dueCount(env.DB),
  };
}

export const GET: APIRoute = async ({ locals }) => {
  const denied = ownerOnly(locals.admin);
  return denied ?? Response.json(await snapshot());
};

export const PUT: APIRoute = async ({ request, locals }) => {
  const denied = ownerOnly(locals.admin);
  if (denied) return denied;
  const blocked = unsafeRequest(request);
  if (blocked) return Response.json({ error: blocked.message }, { status: blocked.status });
  const body = await readObject(request);
  if (!body) return Response.json({ error: 'Send a JSON object.' }, { status: 400 });
  const result = await saveSettings(env.DB, locals.admin!.email, {
    values: (body.values ?? {}) as Record<string, unknown>,
    categories: Array.isArray(body.categories)
      ? (body.categories as { id: string; label: string }[])
      : undefined,
  });
  if (!result.ok)
    return Response.json(
      { error: result.message, errors: result.errors },
      { status: result.status },
    );
  return Response.json(await snapshot());
};
