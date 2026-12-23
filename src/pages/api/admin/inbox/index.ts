// GET /api/admin/inbox?status=new&q=: the left pane of the Inbox, with the tab counts and the early-access tally.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { STATUSES, listMessages } from '../../../../lib/admin/inbox';
import type { MessageStatus } from '../../../../lib/admin/inbox-rules';

export const prerender = false;

export const GET: APIRoute = async ({ url, locals }) => {
  if (!locals.admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const asked = url.searchParams.get('status') ?? 'new';
  const status = STATUSES.includes(asked as MessageStatus) ? (asked as MessageStatus) : 'new';
  return Response.json(await listMessages(env.DB, { status, q: url.searchParams.get('q') ?? '' }));
};
