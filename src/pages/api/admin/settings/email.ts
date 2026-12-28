// /api/admin/settings/email (owner only):
//   GET   who emails are sent as, and whether the domain's SPF, DKIM and DMARC records are in place
//   PUT   {name?, address?, replyTo?}
//   POST  {action: 'test'} sends a test email to the person signed in
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { readObject, unsafeRequest } from '../../../../lib/admin/api';
import {
  domainStatus,
  loadEmailIdentity,
  saveEmailIdentity,
  sendTest,
} from '../../../../lib/admin/settings-email';
import { sendEmail } from '../../../../lib/email/send';

export const prerender = false;

const ownerOnly = (admin: App.Locals['admin']) =>
  !admin
    ? Response.json({ error: 'Sign in required.' }, { status: 401 })
    : admin.role !== 'owner'
      ? Response.json({ error: 'Only the owner can change Settings.' }, { status: 403 })
      : null;

async function snapshot() {
  const identity = await loadEmailIdentity(env.DB);
  return { identity, status: await domainStatus(identity.address) };
}

export const GET: APIRoute = async ({ locals }) =>
  ownerOnly(locals.admin) ?? Response.json(await snapshot());

export const PUT: APIRoute = async ({ request, locals }) => {
  const denied = ownerOnly(locals.admin);
  if (denied) return denied;
  const blocked = unsafeRequest(request);
  if (blocked) return Response.json({ error: blocked.message }, { status: blocked.status });
  const body = await readObject(request);
  if (!body) return Response.json({ error: 'Send a JSON object.' }, { status: 400 });
  const result = await saveEmailIdentity(env.DB, locals.admin!.email, {
    name: body.name as string | undefined,
    address: body.address as string | undefined,
    replyTo: body.replyTo as string | undefined,
  });
  if (!result.ok) {
    return Response.json(
      { error: result.message, errors: result.errors },
      { status: result.status },
    );
  }
  return Response.json(await snapshot());
};

export const POST: APIRoute = async ({ request, locals }) => {
  const denied = ownerOnly(locals.admin);
  if (denied) return denied;
  const blocked = unsafeRequest(request);
  if (blocked) return Response.json({ error: blocked.message }, { status: blocked.status });
  const body = await readObject(request);
  if (body?.action !== 'test') return Response.json({ error: 'Unknown action.' }, { status: 400 });
  const result = await sendTest(locals.admin!.email, sendEmail);
  if (!result.ok) return Response.json({ error: result.reason }, { status: 502 });
  return Response.json({ sentTo: locals.admin!.email });
};
