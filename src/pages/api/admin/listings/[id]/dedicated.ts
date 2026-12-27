// /api/admin/listings/:id/dedicated: the dedicated page behind a listing (or its yearly series).
//   GET  the page, its blocks and the checklist
//   POST {action: 'create' | 'publish' | 'unpublish'}
//   PUT  the whole page (style, search text, written blocks in order, "I've read it")
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { purgeAfterChange } from '../../../../../lib/admin/purge-route';
import {
  createDedicated,
  loadDedicated,
  pageInput,
  saveDedicated,
  setPageStatus,
  type Result,
} from '../../../../../lib/admin/dedicated';

export const prerender = false;

const fail = (r: Extract<Result, { ok: false }>) =>
  Response.json({ error: r.error }, { status: r.status });

export const GET: APIRoute = async ({ params, locals }) => {
  if (!locals.admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const data = await loadDedicated(env.DB, params.id ?? '');
  return data
    ? Response.json(data)
    : Response.json({ error: 'That listing doesn’t exist.' }, { status: 404 });
};

export const POST: APIRoute = async ({ params, request, locals }) => {
  const admin = locals.admin;
  if (!admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { action?: string } | null;
  const id = params.id ?? '';
  const result =
    body?.action === 'create'
      ? await createDedicated(env.DB, admin.email, id)
      : body?.action === 'publish'
        ? await setPageStatus(env.DB, admin.email, id, 'published')
        : body?.action === 'unpublish'
          ? await setPageStatus(env.DB, admin.email, id, 'draft')
          : null;
  if (!result) return Response.json({ error: 'Unknown action.' }, { status: 400 });
  if (!result.ok) return fail(result);
  // The public address now shows (or stops showing) the dedicated page, so its cached copy is cleared.
  if (body?.action !== 'create') await purgeAfterChange(request, id);
  return Response.json(await loadDedicated(env.DB, id));
};

export const PUT: APIRoute = async ({ params, request, locals }) => {
  const admin = locals.admin;
  if (!admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const parsed = pageInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? 'That page isn’t valid.' },
      { status: 400 },
    );
  const id = params.id ?? '';
  const result = await saveDedicated(env.DB, admin.email, id, parsed.data);
  if (!result.ok) return fail(result);
  const data = await loadDedicated(env.DB, id);
  if (data?.page?.status === 'published') await purgeAfterChange(request, id);
  return Response.json(data);
};
