// The one place the site sends email from (ADMIN.md, Stack). Replies in the Inbox call this. The provider is plugged in
// by the emails story; until then nothing is sent and the caller is told so, so nobody thinks a reply went out.

export interface OutgoingEmail {
  to: string;
  subject: string;
  /** Plain text. The HTML version comes with the provider. */
  text: string;
}

export type SendResult = { ok: true } | { ok: false; reason: string };
export type Sender = (email: OutgoingEmail) => Promise<SendResult>;

export const sendEmail: Sender = async () => ({
  ok: false,
  reason: 'Email sending isn’t switched on yet, so nothing was sent.',
});
