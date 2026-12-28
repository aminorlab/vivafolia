// The one place the site sends email from (ADMIN.md, Stack). Everything that sends calls `sendEmail`, so the service
// behind it is one setting: EMAIL_DRIVER.
//   "resend"      Resend (resend.com), with the RESEND_API_KEY secret (README, "Email").
//   "log"         Writes the email to the console and says it was sent. For running locally; never use it live.
//   anything else Nothing is sent, and the caller is told so, so nobody thinks a reply went out.
import { env } from 'cloudflare:workers';
import { wrapReply } from './layout';
import { EMAIL_DEFAULTS, fromLine, loadEmailIdentity } from '../admin/settings-email';

export interface OutgoingEmail {
  to: string;
  subject: string;
  /** Plain text. If there is no `html`, this is put in the template and sent as both. */
  text: string;
  html?: string;
  /** Extra headers, for List-Unsubscribe. */
  headers?: Record<string, string>;
}

export type SendResult = { ok: true } | { ok: false; reason: string };
export type Sender = (email: OutgoingEmail) => Promise<SendResult>;

export const FROM = 'Angie at Vivafolia <notifications@vivafolia.com>';
export const REPLY_TO = 'hello@vivafolia.com';
const API = 'https://api.resend.com/emails';

const OFF = 'Email sending isn’t switched on yet, so nothing was sent.';
const FAILED =
  'The email didn’t go out. Try again in a moment, or copy the reply and send it yourself.';

/** What Resend says went wrong, in words Angie can act on. */
function explain(status: number, name: string | undefined): string {
  if (name === 'validation_error' && status === 403) {
    return 'Resend isn’t set up to send from vivafolia.com yet. Verify the domain in Resend first (README, “Email”).';
  }
  if (
    status === 401 ||
    status === 403 ||
    name === 'invalid_api_key' ||
    name === 'restricted_api_key'
  ) {
    return 'Resend didn’t accept the sending key. Check the RESEND_API_KEY secret (README, “Email”).';
  }
  if (status === 422 || name === 'invalid_to_address') {
    return 'That doesn’t look like a working email address.';
  }
  if (status === 429) return 'Too many emails went out just now. Try again in a little while.';
  return FAILED;
}

type MailEnv = { EMAIL_DRIVER?: string; RESEND_API_KEY?: string; DB?: D1Database };

/** Builds the sender for one environment. Tests pass their own `fetcher`; the site uses `sendEmail` below. */
export function makeSender(e: MailEnv, fetcher: typeof fetch = fetch): Sender {
  return async (email) => {
    const built = email.html
      ? { html: email.html, text: email.text }
      : wrapReply(email.subject, email.text);
    if (e.EMAIL_DRIVER === 'log') {
      console.log(`[email] to ${email.to}: ${email.subject}\n${built.text}`);
      return { ok: true };
    }
    if (e.EMAIL_DRIVER !== 'resend' || !e.RESEND_API_KEY) return { ok: false, reason: OFF };
    // Who it is sent as is a setting (Settings, Email sender); without a database the built-in names are used.
    const who = e.DB ? await loadEmailIdentity(e.DB) : EMAIL_DEFAULTS;
    try {
      const res = await fetcher(API, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${e.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromLine(who),
          to: [email.to],
          reply_to: who.replyTo,
          subject: email.subject,
          html: built.html,
          text: built.text,
          ...(email.headers ? { headers: email.headers } : {}),
        }),
      });
      if (res.ok) return { ok: true };
      const body = (await res.json().catch(() => ({}))) as { name?: string };
      console.error(`[email] Resend refused: ${res.status} ${body.name ?? ''}`);
      return { ok: false, reason: explain(res.status, body.name) };
    } catch {
      console.error('[email] Resend could not be reached');
      return { ok: false, reason: FAILED };
    }
  };
}

export const sendEmail: Sender = (email) => makeSender(env as unknown as MailEnv)(email);
