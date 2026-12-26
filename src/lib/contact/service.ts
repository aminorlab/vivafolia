// POST /api/submissions, the Worker's half (ADMIN.md, Public API). The browser form already checked these answers with
// the same limits (rules.ts); this checks again, because anyone can call the address without the form.
import { z } from 'zod';
import { emailMatchesSite } from './claim';
import {
  COUNTRY_PILLS,
  FEATURE_OPTIONS,
  LIMITS,
  WHY_OPTIONS,
  WRONG_OPTIONS,
  isEmail,
  isHttps,
} from './rules';

const text = (max: number) => z.string().trim().max(max);
const email = text(LIMITS.email).refine(isEmail, 'not an email address');
const https = text(LIMITS.link).refine(isHttps, 'not a full https:// link');

const COUNTRIES = COUNTRY_PILLS.map(([id]) => id) as [string, ...string[]];
const WHYS = WHY_OPTIONS.map((w) => w.id) as [string, ...string[]];

const common = {
  name: text(LIMITS.short).min(1).optional(),
  message: text(LIMITS.long),
  token: z.string().min(1).max(4096),
  // The private organiser-report link the person came from, if any (set by the report's Claim and Correct buttons).
  report: z.string().max(64).optional(),
};
const forListing = { listing_id: z.string().min(1).max(120) };

const Suggest = z
  .strictObject({
    ...common,
    type: z.literal('suggest'),
    email: email.optional(),
    url: https,
    // The event's name, then any note: the form allows up to a name's worth more than a note.
    message: text(LIMITS.long + LIMITS.line + 2).min(3),
    details: z.strictObject({
      country: z.enum(COUNTRIES),
      country_other: text(LIMITS.short),
      city: text(LIMITS.short),
      when: text(LIMITS.short),
      is_organiser: z.boolean().nullable(),
    }),
  })
  .refine((v) => v.details.country !== 'other' || v.details.country_other !== '', {
    message: 'say which country',
    path: ['details'],
  });
const Correct = z.strictObject({
  ...common,
  ...forListing,
  type: z.literal('correct'),
  email: email.optional(),
  url: https.optional(),
  message: text(LIMITS.long).min(10),
  details: z.strictObject({ wrong: z.array(z.enum(WRONG_OPTIONS)).min(1) }),
});
const Claim = z.strictObject({
  ...common,
  ...forListing,
  type: z.literal('claim'),
  name: text(LIMITS.short).min(1),
  email,
  details: z.strictObject({
    role: text(LIMITS.short).min(1),
    confirmed_authority: z.literal(true),
  }),
});
const Remove = z
  .strictObject({
    ...common,
    ...forListing,
    type: z.literal('remove'),
    email,
    details: z.strictObject({ reason: z.enum(WHYS) }),
  })
  .refine((v) => v.details.reason !== 'other' || v.message.length >= 10, {
    message: 'say a little more',
    path: ['message'],
  });
const Early = z.strictObject({
  ...common,
  type: z.literal('early'),
  email,
  details: z.strictObject({
    features: z.array(z.enum(FEATURE_OPTIONS)).min(1),
    organisation: text(LIMITS.line),
    opt_in: z.literal(true),
  }),
});

export const SubmissionSchema = z.discriminatedUnion('type', [
  Suggest,
  Correct,
  Claim,
  Remove,
  Early,
]);
export type ParsedSubmission = z.infer<typeof SubmissionSchema>;

export type SubmitResult =
  { ok: true; id: number } | { ok: false; status: 422; error: string; fields: string[] };

/**
 * Checks and saves one message. `parsed` is the request body without its Turnstile token; the caller has already
 * checked the token and the rate limit. A fix, claim or removal must name a listing that is on the site.
 */
export async function saveSubmission(
  db: D1Database,
  parsed: ParsedSubmission,
  now: Date = new Date(),
): Promise<SubmitResult> {
  const listingId = 'listing_id' in parsed ? parsed.listing_id : null;
  let details: Record<string, unknown> = parsed.details;
  if (listingId) {
    const found = await db
      .prepare('SELECT official_url FROM v_public_listings WHERE id = ?')
      .bind(listingId)
      .first<{ official_url: string }>();
    // Worked out here, never taken from the form: the Inbox shows it as "email is at the official site".
    if (found && parsed.type === 'claim') {
      details = { ...details, domain_match: emailMatchesSite(parsed.email, found.official_url) };
    }
    if (!found) {
      return {
        ok: false,
        status: 422,
        error: 'That listing isn’t on the site.',
        fields: ['listing_id'],
      };
    }
  }
  // From an organiser report: only counts if the link is real, belongs to this listing and hasn't expired.
  const report =
    listingId && parsed.report
      ? await db
          .prepare(
            'SELECT token FROM report_links WHERE token = ? AND listing_id = ? AND expires_at > ?',
          )
          .bind(parsed.report, listingId, now.toISOString())
          .first<{ token: string }>()
      : null;
  const { meta } = await db
    .prepare(
      `INSERT INTO submissions (type, listing_id, name, email, message, url, details, source, report_token, status, handled_by, handled_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      parsed.type,
      listingId,
      parsed.name ?? null,
      'email' in parsed ? (parsed.email ?? null) : null,
      parsed.message,
      'url' in parsed ? (parsed.url ?? null) : null,
      JSON.stringify(details),
      report ? 'report' : 'site',
      report?.token ?? null,
      // Early-access sign-ups need no answer, so they arrive already done and don't fill New.
      parsed.type === 'early' ? 'done' : 'new',
      parsed.type === 'early' ? 'system' : null,
      parsed.type === 'early' ? now.toISOString() : null,
      now.toISOString(),
    )
    .run();
  return { ok: true, id: meta.last_row_id };
}

/** Says which answers were wrong, in the plain way an API caller can act on. */
export function describeIssues(error: z.ZodError): { error: string; fields: string[] } {
  const fields = [...new Set(error.issues.map((i) => String(i.path[0] ?? 'body')))];
  return { error: `These answers are not right: ${fields.join(', ')}.`, fields };
}
