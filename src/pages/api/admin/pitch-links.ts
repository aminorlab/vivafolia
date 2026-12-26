// POST /api/admin/pitch-links {options}: a private Pitch pack link (/p/{token}) that lasts 30 days and shows live numbers.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { makePitchLink, pitchOptions } from '../../../lib/pitch';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals }) => {
  const admin = locals.admin;
  if (!admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { options?: unknown } | null;
  const parsed = pitchOptions.safeParse(body?.options ?? {});
  if (!parsed.success)
    return Response.json({ error: 'Those options aren’t valid.' }, { status: 400 });
  const link = await makePitchLink(env.DB, parsed.data, admin.email);
  const path = `/p/${link.token}`;
  return Response.json({ path, url: new URL(path, request.url).href, expires_at: link.expires_at });
};
