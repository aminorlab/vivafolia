// The one place the site sends email from (ADMIN.md, Stack). Everything that sends calls `sendEmail`, so the service
// behind it is one setting: EMAIL_DRIVER.
//   "cloudflare"  Cloudflare Email Sending, through the EMAIL binding (README, "Email").
//   "log"         Writes the email to the console and says it was sent. For running locally; never use it live.
//   anything else Nothing is sent, and the caller is told so, so nobody thinks a reply went out.
import { env } from 'cloudflare:workers';
import { wrapReply } from './layout';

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

export const FROM = { email: 'notifications@vivafolia.com', name: 'Angie at Vivafolia' };
export const REPLY_TO = 'hello@vivafolia.com';

const OFF = 'Email sending isn’t switched on yet, so nothing was sent.';

/** What Cloudflare calls an error, in words Angie can act on. */
function explain(code: string | undefined): string {
  switch (code) {
    case 'E_SENDER_DOMAIN_NOT_AVAILABLE':
    case 'E_SENDER_DOMAIN_NOT_CONFIGURED':
    case 'E_SENDER_NOT_VERIFIED':
    case 'E_EMAIL_SENDING_NOT_READY':
      return 'Cloudflare isn’t ready to send from vivafolia.com yet. Finish the sending setup in the README, then try again.';
    case 'E_RECIPIENT_SUPPRESSED':
      return 'That address has bounced before, so Cloudflare won’t send to it.';
    case 'E_RECIPIENT_NOT_ALLOWED':
    case 'E_RECIPIENT_PLAN_RESTRICTED':
      return 'Cloudflare won’t send to that address on the current plan.';
    case 'E_RATE_LIMIT_EXCEEDED':
    case 'E_DAILY_LIMIT_EXCEEDED':
      return 'Too many emails went out just now. Try again in a little while.';
    case 'E_VALIDATION_ERROR':
      return 'That doesn’t look like a working email address.';
    default:
      return 'The email didn’t go out. Try again in a moment, or copy the reply and send it yourself.';
  }
}

interface Binding {
  send(message: Record<string, unknown>): Promise<{ messageId?: string }>;
}
type MailEnv = { EMAIL_DRIVER?: string; EMAIL?: Binding };

/** Builds the sender for one environment. Tests pass their own; the site uses `sendEmail` below. */
export function makeSender(e: MailEnv): Sender {
  return async (email) => {
    const built = email.html
      ? { html: email.html, text: email.text }
      : wrapReply(email.subject, email.text);
    if (e.EMAIL_DRIVER === 'log') {
      console.log(`[email] to ${email.to}: ${email.subject}\n${built.text}`);
      return { ok: true };
    }
    if (e.EMAIL_DRIVER !== 'cloudflare' || !e.EMAIL) return { ok: false, reason: OFF };
    try {
      await e.EMAIL.send({
        from: FROM,
        to: email.to,
        replyTo: REPLY_TO,
        subject: email.subject,
        html: built.html,
        text: built.text,
        ...(email.headers ? { headers: email.headers } : {}),
      });
      return { ok: true };
    } catch (err) {
      const code = (err as { code?: string }).code;
      console.error(`[email] send failed: ${code ?? 'no code'}`);
      return { ok: false, reason: explain(code) };
    }
  };
}

export const sendEmail: Sender = (email) => makeSender(env as unknown as MailEnv)(email);
