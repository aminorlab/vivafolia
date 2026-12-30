// Facts about the site that Privacy, Terms and About share, and the decisions that are still open (BRIEF §10).
// Change a value here and every page that uses it follows.

export const SITE = {
  name: 'Vivafolia',
  email: 'hello@vivafolia.com',
  /** The date shown as "Last updated" on Privacy and Terms (YYYY-MM-DD). Change it whenever either page changes. */
  legalUpdated: '2026-12-30',
  /** When About and List your event last changed in a way search engines should know (YYYY-MM-DD). Change it when you edit either page. */
  pagesUpdated: '2026-12-30',
  /** "I reply within 2 working days" (Singapore working days). One value, used on the pages, in forms and in emails. */
  replyWorkingDays: 2,
  /**
   * The postal address in every email's footer (EMAILS.md). Still to decide, as in Terms. While it is empty the footer
   * reads "Vivafolia · Privacy" and leaves the address out.
   */
  businessAddress: '' as string,
} as const;

/** How long personal details are kept. The Privacy page prints these and the nightly clean-up (src/jobs/clean-up.ts) acts on them. */
export const RETENTION = {
  /** Days after someone unsubscribes before the nightly clean-up deletes their details: 1 day, plus the next night's run, keeps the "2 working days" Privacy promises. */
  unsubscribeDays: 1,
  /** Months after a form message is handled before it is deleted. */
  messageMonths: 3,
} as const;

/**
 * Wording on Privacy and Terms that is worth changing in one place: the pages read these values. Every one is
 * confirmed, so the text shows as plain wording. Edit `text` to change what the page says (an empty text shows nothing).
 * Set `confirmed` to false to highlight a piece of wording on the page again while it is being reconsidered.
 */
export interface Decision {
  text: string;
  confirmed: boolean;
}

const confirmed = (text: string): Decision => ({ text, confirmed: true });

export const DECISIONS = {
  /** Privacy, "Who runs Vivafolia": the business name and registration number, if you want them shown. Empty shows nothing; for example ', under Inspired Trip (number)'. */
  business: confirmed(''),
  /** Privacy, forms and "Who else handles data": the email provider (set in Sprint 7). */
  emailProvider: confirmed('Resend'),
  emailProviderShort: confirmed('Resend'),
  /** Privacy: how soon your details are deleted after someone unsubscribes from the early-access list. */
  unsubscribeDays: confirmed('2 working days'),
  /** Privacy: how long messages are kept after they are handled. The nightly clean-up job reads the same value. */
  keepMessages: confirmed(`${RETENTION.messageMonths} months`),
  /** Privacy: how soon you answer a request to see, correct or delete someone's data. */
  requestDays: confirmed('2 working days'),
  /** Terms: which country's law applies. */
  law: confirmed('Singapore'),
} satisfies Record<string, Decision>;
