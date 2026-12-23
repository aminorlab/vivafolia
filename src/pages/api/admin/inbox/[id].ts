// GET /api/admin/inbox/:id: one message with everything the right pane shows.
// POST /api/admin/inbox/:id: { action: 'status' | 'note' | 'reply' | 'approve_claim' | 'create_draft', ... }.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { badBody, readObject } from '../../../../lib/admin/api';
import {
  approveClaim,
  changeStatus,
  createDraftFromSuggestion,
  getMessage,
  saveNote,
  sendReply,
} from '../../../../lib/admin/inbox';
import type { MessageStatus } from '../../../../lib/admin/inbox-rules';
import { purgeAfterChange } from '../../../../lib/admin/purge-route';

export const prerender = false;

const numberOf = (v: string | undefined) => (v && /^\d{1,9}$/.test(v) ? Number(v) : null);
const text = (v: unknown) => (typeof v === 'string' ? v : '');

export const GET: APIRoute = async ({ params, locals }) => {
  if (!locals.admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const id = numberOf(params.id);
  const message = id === null ? null : await getMessage(env.DB, id);
  if (!message) return Response.json({ error: 'That message doesn’t exist.' }, { status: 404 });
  return Response.json({ message });
};

export const POST: APIRoute = async ({ params, request, locals }) => {
  const admin = locals.admin;
  if (!admin) return Response.json({ error: 'Sign in required.' }, { status: 401 });
  const id = numberOf(params.id);
  if (id === null) return Response.json({ error: 'That message doesn’t exist.' }, { status: 404 });
  const body = await readObject(request);
  if (!body) return badBody();

  let result;
  switch (body.action) {
    case 'status':
      result = await changeStatus(env.DB, admin.email, id, text(body.status) as MessageStatus);
      break;
    case 'note':
      result = await saveNote(env.DB, admin.email, id, text(body.note));
      break;
    case 'reply':
      result = await sendReply(env.DB, admin.email, id, {
        subject: text(body.subject),
        body: text(body.body),
      });
      break;
    case 'approve_claim': {
      result = await approveClaim(env.DB, admin.email, id);
      if (result.ok) {
        // The listing page now says "Details confirmed by the organiser".
        const purge = await purgeAfterChange(request, result.listingId);
        return Response.json({ ...result, purge });
      }
      break;
    }
    case 'create_draft':
      result = await createDraftFromSuggestion(env.DB, admin.email, id);
      break;
    default:
      return Response.json({ error: 'Unknown action.' }, { status: 400 });
  }
  if (!result.ok) {
    const { status, ...rest } = result;
    return Response.json({ error: result.message, ...rest }, { status });
  }
  return Response.json(result);
};
