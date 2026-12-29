// Facts about the site that Privacy, Terms and About share, and the decisions that are still open (BRIEF §10).
// Change a value here and every page that uses it follows.

export const SITE = {
  name: 'Vivafolia',
  email: 'hello@vivafolia.com',
  /** The date shown as "Last updated" on Privacy and Terms (YYYY-MM-DD). Change it whenever either page changes. */
  legalUpdated: '2026-12-01',
  /** When About and List your event last changed in a way search engines should know (YYYY-MM-DD). Change it when you edit either page. */
  pagesUpdated: '2026-12-29',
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
  /** Days after someone unsubscribes from the early-access list before their details are deleted. */
  unsubscribeDays: 30,
  /** Months after a form message is handled before it is deleted. */
  messageMonths: 24,
} as const;

/**
 * Wording that needs a decision, and what the page says until then. While `confirmed` is false the text is
 * highlighted on the page and a "Draft for review" note shows at the top; once you set it to true the highlight
 * goes, and when every one is confirmed the note goes too. Edit `text` to the final wording when you confirm it.
 * An empty confirmed text shows nothing (for a sentence that only applies when you have registered a business).
 */
export interface Decision {
  text: string;
  confirmed: boolean;
}

const open = (text: string): Decision => ({ text, confirmed: false });

export const DECISIONS = {
  /** Privacy, "Who runs Vivafolia": the business name and registration number, if you register one. */
  business: open('Add a business name and registration number if you register one.'),
  /** Privacy, forms and "Who else handles data": the email provider (set in Sprint 7). */
  emailProvider: open('(Resend)'),
  emailProviderShort: open('(Resend)'),
  /** Privacy: how soon your details are deleted after someone unsubscribes from the early-access list. */
  unsubscribeDays: open(`${RETENTION.unsubscribeDays} days`),
  /** Privacy: how long messages are kept after they are handled. The nightly clean-up job reads the same value. */
  keepMessages: open(`${RETENTION.messageMonths} months`),
  /** Privacy: how soon you answer a request to see, correct or delete someone's data. */
  requestDays: open('30 days'),
  /** Terms: the limit on liability. Have a lawyer word it. */
  liability: open('Have a lawyer word this limit.'),
  /** Terms: which country's law applies. */
  law: open('Singapore'),
} satisfies Record<string, Decision>;

/** Every decision that is still open, so a page can say it is a draft. */
export const openDecisions = (): string[] =>
  Object.entries(DECISIONS)
    .filter(([, d]) => !d.confirmed)
    .map(([k]) => k);
