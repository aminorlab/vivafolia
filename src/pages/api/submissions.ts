// POST /api/submissions: what the five /contact forms send (ADMIN.md, Public API). Checks, in order: the request is
// ours and JSON, the person is not sending too fast, the Turnstile token is real, the answers are right. Then it
// saves the message and replies with its id, which the form shows as the reference number.
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { readObject, unsafeRequest } from '../../lib/admin/api';
import { submissionLimiter } from '../../lib/contact/rate-limit';
import { SubmissionSchema, describeIssues, saveSubmission } from '../../lib/contact/service';
import { verifyTurnstile } from '../../lib/contact/turnstile';
import { sendFormReply } from '../../lib/email/form-replies';

export const prerender = false;

const quiet = { 'Cache-Control': 'no-store' };
const say = (status: number, body: object, extra: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { ...quiet, ...extra } });

export const POST: APIRoute = async ({ request, locals }) => {
  const unsafe = unsafeRequest(request);
  if (unsafe) return say(unsafe.status, { error: unsafe.message });

  // Cloudflare adds the visitor's address to every request. A local run (this computer, no address or a loopback one)
  // is not limited, so the tests can send as many as they like.
  const ip = request.headers.get('CF-Connecting-IP');
  const local = !ip || ip === '127.0.0.1' || ip === '::1';
  const tried = local ? { ok: true as const } : submissionLimiter.hit(ip);
  if (!tried.ok) {
    return say(
      429,
      { error: 'That’s a lot of messages in a short time. Please try again in a few minutes.' },
      { 'Retry-After': String(tried.retryAfter) },
    );
  }

  const body = await readObject(request);
  if (!body) return say(400, { error: 'Send a JSON object.' });

  const parsed = SubmissionSchema.safeParse(body);
  if (!parsed.success) return say(422, describeIssues(parsed.error));
  const { token, ...submission } = parsed.data;

  if (!(await verifyTurnstile(env.TURNSTILE_SECRET, token, ip))) {
    return say(403, {
      error: 'The spam check didn’t pass. Please wait a moment and send it again.',
    });
  }

  const saved = await saveSubmission(env.DB, submission as typeof parsed.data);
  if (!saved.ok) return say(saved.status, { error: saved.error, fields: saved.fields });
  // The thank-you email goes after the answer, so the form never waits on it, and a failed email never undoes a saved message.
  const mail = sendFormReply(env.DB, saved.id, {
    origin: new URL(request.url).origin,
    secret: env.UNSUBSCRIBE_SECRET,
  });
  if (locals.cfContext) locals.cfContext.waitUntil(mail);
  else await mail;
  return say(201, { id: saved.id });
};
