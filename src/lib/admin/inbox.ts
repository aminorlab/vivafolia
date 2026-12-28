// The Inbox (ADMIN.md §7): reading the messages the /contact forms save, and the few things that can be done to them.
// Every change is written together with its audit-log row in one batch, so none is saved without its record.
import { auditStatement } from './audit';
import { toCsv } from './csv';
import {
  LINK_WARNING,
  REASON_LABEL,
  STATUS_LABEL,
  TYPE_LABEL,
  classifyLink,
  dueDate,
  sgDate,
  titleOf,
  workingDaysTaken,
  type MessageStatus,
  type MessageType,
} from './inbox-rules';
import { fillReply, SAVED_REPLIES, type SavedReply } from './saved-replies';
import { loadSettings } from './settings';
import { loadReplyOverrides } from './settings-email';
import { findPageUser, saveListing, similarity, startListing } from './listing-service';
import { domainOf } from '../contact/strip';
import { sendEmail, type Sender } from '../email/send';
import { formatDateShort } from '../format';

export const STATUSES: MessageStatus[] = ['new', 'in_progress', 'done', 'rejected'];

interface Row {
  id: number;
  type: MessageType;
  listing_id: string | null;
  name: string | null;
  email: string | null;
  message: string;
  url: string | null;
  details: string | null;
  source: 'site' | 'report';
  report_token: string | null;
  status: MessageStatus;
  draft_listing_id: string | null;
  internal_note: string | null;
  created_at: string;
  handled_by: string | null;
  handled_at: string | null;
  unsubscribed_at: string | null;
  listing_name: string | null;
  claimed_by_email: string | null;
  priority: number;
}

const SELECT = `
  SELECT s.*, l.name AS listing_name, l.claimed_by_email,
         EXISTS (SELECT 1 FROM listings c WHERE c.claimed_by_email IS NOT NULL
                 AND s.email IS NOT NULL AND lower(c.claimed_by_email) = lower(s.email)) AS priority
  FROM submissions s LEFT JOIN listings l ON l.id = s.listing_id`;

const detailsOf = (r: Pick<Row, 'details'>): Record<string, unknown> => {
  try {
    const v: unknown = r.details ? JSON.parse(r.details) : {};
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
const whoOf = (r: Pick<Row, 'name' | 'email'>) =>
  [r.name, r.email].filter(Boolean).join(' · ') || 'No name or email';

// ───────────────────────── the list ─────────────────────────

export interface ListItem {
  id: number;
  type: MessageType;
  typeLabel: string;
  status: MessageStatus;
  title: string;
  who: string;
  created_at: string;
  /** A removal still open: the day a reply is due, and whether that day has passed. */
  due: { date: string; overdue: boolean } | null;
  /** From someone who has claimed a listing: shown first. */
  priority: boolean;
}

export interface Tally {
  people: number;
  features: { label: string; count: number }[];
}

export interface InboxList {
  /** The working-day reply deadline for removal requests (Settings, Inbox and replies). */
  removalDays: number;
  messages: ListItem[];
  counts: Record<MessageStatus, number>;
  tally: Tally;
}

const LIMIT = 200;

function dueOf(r: Pick<Row, 'type' | 'status' | 'created_at'>, now: Date, days = 2) {
  if (r.type !== 'remove' || (r.status !== 'new' && r.status !== 'in_progress')) return null;
  const date = dueDate(r.created_at, days);
  return { date, overdue: date < sgDate(now.toISOString()) };
}

export async function listMessages(
  db: D1Database,
  opts: { status?: MessageStatus; q?: string } = {},
  now: Date = new Date(),
): Promise<InboxList> {
  const where: string[] = [];
  const args: string[] = [];
  where.push('s.status = ?');
  args.push(opts.status ?? 'new');
  const q = (opts.q ?? '').trim().slice(0, 80);
  if (q) {
    const like = `%${q.replace(/[!%_]/g, '!$&')}%`;
    where.push(
      `(s.name LIKE ? ESCAPE '!' OR s.email LIKE ? ESCAPE '!' OR s.message LIKE ? ESCAPE '!'
        OR l.name LIKE ? ESCAPE '!' OR l.id LIKE ? ESCAPE '!')`,
    );
    args.push(like, like, like, like, like);
  }
  const days = (await loadSettings(db)).removal_reply_working_days;
  const [rows, countRows, tally] = await Promise.all([
    db
      .prepare(
        `${SELECT} WHERE ${where.join(' AND ')} ORDER BY priority DESC, s.created_at DESC, s.id DESC LIMIT ${LIMIT}`,
      )
      .bind(...args)
      .all<Row>(),
    db
      .prepare('SELECT status, COUNT(*) AS n FROM submissions GROUP BY status')
      .all<{ status: MessageStatus; n: number }>(),
    earlyTally(db),
  ]);
  const counts: Record<MessageStatus, number> = { new: 0, in_progress: 0, done: 0, rejected: 0 };
  for (const c of countRows.results) counts[c.status] = c.n;
  return {
    removalDays: days,
    messages: rows.results.map((r) => ({
      id: r.id,
      type: r.type,
      typeLabel: TYPE_LABEL[r.type],
      status: r.status,
      title: titleOf({
        type: r.type,
        message: r.message,
        listingName: r.listing_name,
        details: detailsOf(r),
      }),
      who: whoOf(r),
      created_at: r.created_at,
      due: dueOf(r, now, days),
      priority: !!r.priority,
    })),
    counts,
    tally,
  };
}

/** What the sidebar's badge shows: messages nobody has dealt with yet. */
export async function newCount(db: D1Database): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM submissions WHERE status = 'new'")
    .first<{ n: number }>();
  return row?.n ?? 0;
}

// ───────────────────────── early access ─────────────────────────

interface EarlyRow {
  email: string | null;
  name: string | null;
  message: string;
  details: string | null;
  created_at: string;
}

/** People who ticked "Email me" and have not left the list. */
async function subscribed(db: D1Database): Promise<EarlyRow[]> {
  const { results } = await db
    .prepare(
      `SELECT email, name, message, details, created_at FROM submissions
       WHERE type = 'early' AND unsubscribed_at IS NULL AND email IS NOT NULL
         AND json_extract(details, '$.opt_in') = 1
       ORDER BY created_at, id`,
    )
    .all<EarlyRow>();
  return results;
}

/** "List it yourself 34 · Feature page 21 · …": how many people want each planned tool, most wanted first. */
export async function earlyTally(db: D1Database): Promise<Tally> {
  const rows = await subscribed(db);
  const counts = new Map<string, number>();
  for (const r of rows) {
    const f = detailsOf(r).features;
    if (Array.isArray(f))
      for (const x of f) counts.set(String(x), (counts.get(String(x)) ?? 0) + 1);
  }
  const features = [...counts]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  return { people: rows.length, features };
}

/** The mailing list for an announcement: subscribed people only. */
export async function earlyCsv(db: D1Database): Promise<string> {
  const rows = await subscribed(db);
  return toCsv([
    ['email', 'name', 'organisation', 'would_use', 'idea', 'joined'],
    ...rows.map((r) => {
      const d = detailsOf(r);
      return [
        r.email ?? '',
        r.name ?? '',
        String(d.organisation ?? ''),
        Array.isArray(d.features) ? d.features.join('; ') : '',
        r.message,
        r.created_at.slice(0, 10),
      ];
    }),
  ]);
}

// ───────────────────────── one message ─────────────────────────

export interface Check {
  ok: boolean;
  text: string;
}
export interface ListingBrief {
  id: string;
  name: string;
  status: 'draft' | 'published' | 'archived';
  path: string | null;
  place: string;
  dates: string;
  day: string;
  month: string;
  category: string | null;
  bg: string;
  ink: string;
  claimedBy: string | null;
  official: string;
  /** What the listing shows now, by the things a correction can name. */
  now: Record<string, string>;
}
export interface Event {
  label: string;
  at: string;
  by: string | null;
}
export interface Detail {
  id: number;
  type: MessageType;
  typeLabel: string;
  status: MessageStatus;
  statusLabel: string;
  title: string;
  name: string | null;
  email: string | null;
  who: string;
  via: string;
  message: string;
  url: string | null;
  details: Record<string, unknown>;
  answers: { label: string; value: string }[];
  created_at: string;
  handled_at: string | null;
  handled_by: string | null;
  note: string;
  draftListingId: string | null;
  unsubscribed: boolean;
  listing: ListingBrief | null;
  checks: Check[];
  due: { date: string; overdue: boolean } | null;
  replies: { id: number; body: string; sent_by: string; sent_at: string }[];
  saved: SavedReply[];
  timeline: Event[];
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

interface ListingRow {
  id: string;
  name: string;
  status: 'draft' | 'published' | 'archived';
  location_scope: string;
  venue_name: string;
  locality: string;
  admin_area: string;
  country_id: string;
  country_name: string;
  country_slug: string;
  date_status: string;
  start_date: string | null;
  end_date: string | null;
  when_override: string | null;
  cost_text: string;
  official_url: string;
  category_id: string | null;
  claimed_by_email: string | null;
  series_id: string | null;
  cat_label: string | null;
  bg: string | null;
  ink: string | null;
  time_text: string | null;
}

async function loadListingBrief(db: D1Database, id: string): Promise<ListingBrief | null> {
  const r = await db
    .prepare(
      `SELECT l.id, l.name, l.status, l.location_scope, l.venue_name, l.locality, l.admin_area, l.country_id,
              c.name AS country_name, c.slug AS country_slug, l.date_status, l.start_date, l.end_date, l.when_override,
              l.cost_text, l.official_url, l.category_id, l.claimed_by_email, l.series_id,
              k.label AS cat_label, k.bg, k.ink,
              (SELECT group_concat(CASE WHEN t.start_time IS NULL THEN NULL
                      ELSE t.start_time || COALESCE('–' || t.end_time, '') END, ', ')
                 FROM listing_times t WHERE t.listing_id = l.id) AS time_text
       FROM listings l JOIN countries c ON c.id = l.country_id LEFT JOIN categories k ON k.id = l.category_id
       WHERE l.id = ?`,
    )
    .bind(id)
    .first<ListingRow>();
  if (!r) return null;
  const known = r.date_status !== 'tba' && !!r.start_date;
  const dates =
    r.when_override ||
    (known ? formatDateShort(r.start_date!, r.end_date) : 'Dates to be announced');
  const place =
    r.location_scope === 'country'
      ? `Across ${r.country_name}`
      : [
          ...new Set([r.venue_name, r.locality || r.admin_area, r.country_name].filter(Boolean)),
        ].join(', ');
  const live = await db
    .prepare('SELECT path FROM v_public_listings WHERE id = ?')
    .bind(id)
    .first<{ path: string }>();
  return {
    id: r.id,
    name: r.name,
    status: r.status,
    path: live?.path ?? null,
    place,
    dates,
    day: known ? String(Number(r.start_date!.slice(8, 10))) : 'TBA',
    month: known ? MONTHS[Number(r.start_date!.slice(5, 7)) - 1]! : '',
    category: r.cat_label,
    bg: r.bg ?? '#244B50',
    ink: r.ink ?? '#FFFFFF',
    claimedBy: r.claimed_by_email,
    official: r.official_url,
    now: {
      Dates: dates,
      Times: r.time_text || 'No times listed',
      Place: place,
      Cost: r.cost_text || 'Not listed yet',
      'Official link': r.official_url || 'None',
      'Cancelled or postponed': 'Not marked as cancelled or postponed',
    },
  };
}

const COUNTRY_NAME: Record<string, string> = {
  sg: 'Singapore',
  my: 'Malaysia',
  th: 'Thailand',
  kr: 'South Korea',
  jp: 'Japan',
  tw: 'Taiwan',
};

/** The form's own answers, in words. */
function answersOf(r: Row, d: Record<string, unknown>): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  const add = (label: string, v: unknown) => {
    const s = Array.isArray(v)
      ? v.join(', ')
      : v === true
        ? 'Yes'
        : v === false
          ? 'No'
          : String(v ?? '').trim();
    if (s) out.push({ label, value: s });
  };
  if (r.type === 'suggest') {
    const c = String(d.country ?? '');
    add(
      'Country',
      c === 'other' ? `Somewhere else: ${d.country_other ?? ''}` : (COUNTRY_NAME[c] ?? c),
    );
    add('City or area', d.city);
    add('When, roughly', d.when);
    add('Their event?', d.is_organiser === null ? '' : d.is_organiser);
  } else if (r.type === 'correct') {
    add('What’s wrong', d.wrong);
  } else if (r.type === 'claim') {
    add('Role', d.role);
    add('Says they can speak for it', d.confirmed_authority);
  } else if (r.type === 'remove') {
    add('Reason', REASON_LABEL[String(d.reason)] ?? d.reason);
  } else {
    add('Would use', d.features);
    add('Event or organisation', d.organisation);
    add('Agreed to be emailed', d.opt_in);
  }
  return out;
}

async function suggestChecks(db: D1Database, r: Row, d: Record<string, unknown>): Promise<Check[]> {
  const checks: Check[] = [];
  const url = r.url ?? '';
  checks.push(
    url.startsWith('https://')
      ? { ok: true, text: 'Public link included' }
      : { ok: false, text: 'No public link included' },
  );
  const country = String(d.country ?? '');
  if (country === 'other' || !country) {
    checks.push({
      ok: false,
      text: `Not in a live country: ${String(d.country_other ?? '') || 'somewhere else'}`,
    });
  } else {
    const c = await db
      .prepare('SELECT name, is_live FROM countries WHERE id = ?')
      .bind(country)
      .first<{ name: string; is_live: number }>();
    checks.push(
      c?.is_live
        ? { ok: true, text: `In a live country: ${c.name}` }
        : { ok: false, text: `Not live yet: ${c?.name ?? country}` },
    );
  }
  const eventName = r.message.split('\n')[0] ?? '';
  const where = String(d.city ?? '') || COUNTRY_NAME[country] || 'that country';
  let twin: { id: string; name: string } | null = null;
  if (url.startsWith('https://')) twin = await findPageUser(db, url);
  if (!twin && country && country !== 'other') {
    const { results } = await db
      .prepare("SELECT id, name FROM listings WHERE country_id = ? AND status <> 'archived'")
      .bind(country)
      .all<{ id: string; name: string }>();
    twin = results.find((o) => similarity(eventName, o.name) >= 0.9) ?? null;
  }
  checks.push(
    twin
      ? { ok: false, text: `Possibly already listed as “${twin.name}”` }
      : { ok: true, text: `Not already listed (no similar listing in ${where})` },
  );
  const kind = url ? classifyLink(url) : 'official';
  if (kind !== 'official') checks.push({ ok: false, text: LINK_WARNING[kind] });
  return checks;
}

async function claimChecks(
  db: D1Database,
  r: Row,
  d: Record<string, unknown>,
  listing: ListingBrief | null,
): Promise<Check[]> {
  const site = domainOf(listing?.official ?? '');
  const checks: Check[] = [
    d.domain_match === true
      ? { ok: true, text: `Email domain matches the official site (${site})` }
      : {
          ok: false,
          text: `Email isn’t at the official site${site ? ` (${site})` : ''}: ask for proof`,
        },
  ];
  if (r.source === 'report') {
    const link = r.report_token
      ? await db
          .prepare('SELECT created_at FROM report_links WHERE token = ?')
          .bind(r.report_token)
          .first<{ created_at: string }>()
      : null;
    checks.push({
      ok: true,
      text: link
        ? `Came from the organiser report you sent on ${formatDateShort(sgDate(link.created_at))}`
        : 'Came from an organiser report link',
    });
  } else {
    checks.push({ ok: false, text: 'Did not come from an organiser report link' });
  }
  const other = listing?.claimedBy
    ? listing.claimedBy
    : (
        await db
          .prepare(
            "SELECT email FROM submissions WHERE type = 'claim' AND listing_id = ? AND id <> ? AND status = 'done' LIMIT 1",
          )
          .bind(r.listing_id ?? '', r.id)
          .first<{ email: string }>()
      )?.email;
  checks.push(
    other
      ? { ok: false, text: `Listing already claimed by ${other}` }
      : { ok: true, text: 'Listing has no other claim' },
  );
  return checks;
}

function removeChecks(r: Row, listing: ListingBrief | null, replies: Detail['replies']): Check[] {
  const archived = listing?.status === 'archived';
  const first = replies[0];
  const checks: Check[] = [
    archived
      ? { ok: true, text: 'Listing archived: no longer on the site' }
      : { ok: false, text: 'Listing still on the site: archive it, then reply' },
    first
      ? { ok: true, text: `Reply sent ${formatDateShort(sgDate(first.sent_at))}` }
      : { ok: false, text: 'No reply sent yet' },
  ];
  const finished = first?.sent_at ?? r.handled_at;
  if (finished) {
    const days = workingDaysTaken(r.created_at, finished);
    checks.push({
      ok: days <= 2,
      text:
        days <= 2 ? 'Within 2 working days' : `Took ${days} working days: more than the 2 promised`,
    });
  }
  return checks;
}

const EVENT_LABEL: Record<MessageType, string> = {
  suggest: 'Suggestion received',
  correct: 'Correction received',
  claim: 'Claim received',
  remove: 'Removal request received',
  early: 'Signed up for early access',
};
const STATUS_EVENT: Record<MessageStatus, string> = {
  new: 'Reopened',
  in_progress: 'Status → In progress',
  done: 'Marked done',
  rejected: 'Rejected',
};

async function timelineOf(db: D1Database, r: Row, replies: Detail['replies']): Promise<Event[]> {
  const events: Event[] = [{ label: EVENT_LABEL[r.type], at: r.created_at, by: null }];
  const { results } = await db
    .prepare(
      `SELECT user_email, action, entity, diff, created_at FROM audit_log
       WHERE (entity = 'submission' AND entity_id = ?1)
          OR (entity = 'listing' AND entity_id = ?2 AND action IN ('archive', 'restore') AND created_at >= ?3)
       ORDER BY created_at, id`,
    )
    .bind(String(r.id), r.listing_id ?? '', r.created_at)
    .all<{
      user_email: string;
      action: string;
      entity: string;
      diff: string | null;
      created_at: string;
    }>();
  for (const a of results) {
    const diff: Record<string, [unknown, unknown]> = a.diff ? JSON.parse(a.diff) : {};
    let label: string | null = null;
    if (a.entity === 'listing')
      label = a.action === 'archive' ? 'Listing archived' : 'Listing restored';
    else if (a.action === 'claim') label = 'Claim approved';
    else if (diff.status) label = STATUS_EVENT[diff.status[1] as MessageStatus] ?? null;
    else if (diff.draft_listing_id) label = 'Draft created';
    else if (diff.internal_note) label = 'Note saved';
    if (label) events.push({ label, at: a.created_at, by: a.user_email });
  }
  for (const p of replies) events.push({ label: 'Reply sent', at: p.sent_at, by: p.sent_by });
  return events.sort((a, b) => a.at.localeCompare(b.at));
}

export async function getMessage(
  db: D1Database,
  id: number,
  now: Date = new Date(),
): Promise<Detail | null> {
  const r = await db.prepare(`${SELECT} WHERE s.id = ?`).bind(id).first<Row>();
  if (!r) return null;
  const d = detailsOf(r);
  const [listing, replyRows] = await Promise.all([
    r.listing_id ? loadListingBrief(db, r.listing_id) : Promise.resolve(null),
    db
      .prepare(
        'SELECT id, body, sent_by, sent_at FROM submission_replies WHERE submission_id = ? ORDER BY sent_at, id',
      )
      .bind(id)
      .all<Detail['replies'][number]>(),
  ]);
  const replies = replyRows.results;
  let checks: Check[] = [];
  if (r.type === 'suggest') checks = await suggestChecks(db, r, d);
  else if (r.type === 'claim') checks = await claimChecks(db, r, d, listing);
  else if (r.type === 'remove') checks = removeChecks(r, listing, replies);

  const title = titleOf({
    type: r.type,
    message: r.message,
    listingName: r.listing_name,
    details: d,
  });
  const ctx = {
    name: r.name,
    listing: listing?.name ?? null,
    event: r.type === 'suggest' ? (r.message.split('\n')[0] ?? null) : null,
    link: listing?.path ? `https://vivafolia.com${listing.path}` : null,
    change: r.type === 'correct' ? r.message : null,
    domain: domainOf(listing?.official ?? ''),
  };
  const edits = await loadReplyOverrides(db);
  const saved = SAVED_REPLIES[r.type].map((s) => ({
    ...s,
    ...edits.get(s.id),
    subject: fillReply(edits.get(s.id)?.subject ?? s.subject, ctx),
    body: fillReply(edits.get(s.id)?.body ?? s.body, ctx),
  }));

  return {
    id: r.id,
    type: r.type,
    typeLabel: TYPE_LABEL[r.type],
    status: r.status,
    statusLabel: STATUS_LABEL[r.status],
    title,
    name: r.name,
    email: r.email,
    who: whoOf(r),
    via:
      r.source === 'report'
        ? 'via the organiser report link'
        : `via “${FORM_NAME[r.type]}” on the site`,
    message: r.message,
    url: r.url,
    details: d,
    answers: answersOf(r, d),
    created_at: r.created_at,
    handled_at: r.handled_at,
    handled_by: r.handled_by,
    note: r.internal_note ?? '',
    draftListingId: r.draft_listing_id,
    unsubscribed: !!r.unsubscribed_at,
    listing,
    checks,
    due: dueOf(r, now, (await loadSettings(db)).removal_reply_working_days),
    replies,
    saved,
    timeline: await timelineOf(db, r, replies),
  };
}

export const FORM_NAME: Record<MessageType, string> = {
  suggest: 'Suggest an event',
  correct: 'Fix a listing',
  claim: 'Claim a listing',
  remove: 'Remove a listing',
  early: 'Organiser early access',
};

// ───────────────────────── changes ─────────────────────────

export type Outcome<T = object> =
  ({ ok: true } & T) | { ok: false; status: 400 | 404 | 409 | 422 | 503; message: string };
const fail = (
  status: 400 | 404 | 409 | 422 | 503,
  message: string,
): { ok: false; status: typeof status; message: string } => ({
  ok: false,
  status,
  message,
});

async function find(db: D1Database, id: number): Promise<Row | null> {
  return db.prepare(`${SELECT} WHERE s.id = ?`).bind(id).first<Row>();
}

export async function changeStatus(
  db: D1Database,
  email: string,
  id: number,
  next: MessageStatus,
  now: Date = new Date(),
): Promise<Outcome> {
  if (!STATUSES.includes(next)) return fail(400, 'That isn’t a status.');
  const r = await find(db, id);
  if (!r) return fail(404, 'That message doesn’t exist.');
  if (r.status === next) return { ok: true };
  const finished = next === 'done' || next === 'rejected';
  const stamp = now.toISOString();
  await db.batch([
    db
      .prepare('UPDATE submissions SET status = ?, handled_by = ?, handled_at = ? WHERE id = ?')
      .bind(next, finished ? email : null, finished ? stamp : null, id),
    auditStatement(
      db,
      {
        email,
        action: 'update',
        entity: 'submission',
        entityId: String(id),
        diff: { status: [r.status, next] },
      },
      now,
    ),
  ]);
  return { ok: true };
}

export async function saveNote(
  db: D1Database,
  email: string,
  id: number,
  note: string,
  now: Date = new Date(),
): Promise<Outcome> {
  const text = note.trim();
  if (text.length > 1000) return fail(422, 'Keep the note to 1,000 characters or fewer.');
  const r = await find(db, id);
  if (!r) return fail(404, 'That message doesn’t exist.');
  if ((r.internal_note ?? '') === text) return { ok: true };
  await db.batch([
    db.prepare('UPDATE submissions SET internal_note = ? WHERE id = ?').bind(text || null, id),
    auditStatement(
      db,
      {
        email,
        action: 'update',
        entity: 'submission',
        entityId: String(id),
        diff: { internal_note: [r.internal_note, text || null] },
      },
      now,
    ),
  ]);
  return { ok: true };
}

/** Marks the sender as the listing's organiser (ADMIN.md §7, Claim). The public label follows on the listing page. */
export async function approveClaim(
  db: D1Database,
  email: string,
  id: number,
  now: Date = new Date(),
): Promise<Outcome<{ listingId: string }>> {
  const r = await find(db, id);
  if (!r) return fail(404, 'That message doesn’t exist.');
  if (r.type !== 'claim' || !r.listing_id || !r.email) return fail(400, 'This isn’t a claim.');
  const listing = await db
    .prepare('SELECT claimed_by_email, status FROM listings WHERE id = ?')
    .bind(r.listing_id)
    .first<{ claimed_by_email: string | null; status: string }>();
  if (!listing) return fail(404, 'That listing doesn’t exist.');
  if (listing.claimed_by_email)
    return fail(409, `This listing is already claimed by ${listing.claimed_by_email}.`);
  const stamp = now.toISOString();
  await db.batch([
    db
      .prepare(
        'UPDATE listings SET claimed_at = ?, claimed_by_email = ?, updated_at = ? WHERE id = ?',
      )
      .bind(stamp, r.email, stamp, r.listing_id),
    db
      .prepare(
        "UPDATE submissions SET status = 'done', handled_by = ?, handled_at = ? WHERE id = ?",
      )
      .bind(email, stamp, id),
    auditStatement(
      db,
      {
        email,
        action: 'claim',
        entity: 'listing',
        entityId: r.listing_id,
        diff: { claimed_by_email: [null, r.email] },
      },
      now,
    ),
    auditStatement(
      db,
      {
        email,
        action: 'claim',
        entity: 'submission',
        entityId: String(id),
        diff: { status: [r.status, 'done'] },
      },
      now,
    ),
  ]);
  return { ok: true, listingId: r.listing_id };
}

/** "Create draft from this": a draft with the suggestion's link, name and city, tied to the message. */
export async function createDraftFromSuggestion(
  db: D1Database,
  email: string,
  id: number,
  now: Date = new Date(),
): Promise<
  | Outcome<{ listingId: string }>
  | { ok: false; status: 409; message: string; existing: { id: string; name: string } }
> {
  const r = await find(db, id);
  if (!r) return fail(404, 'That message doesn’t exist.');
  if (r.type !== 'suggest') return fail(400, 'Only a suggestion can start a draft.');
  if (r.draft_listing_id) return { ok: true, listingId: r.draft_listing_id };
  const d = detailsOf(r);
  const country = String(d.country ?? '');
  if (!country || country === 'other') {
    return fail(
      422,
      'That country isn’t on Vivafolia yet, so there is nowhere to put a draft. Reply to say so instead.',
    );
  }
  const started = await startListing(db, email, r.url, now, { kind: 'event', country_id: country });
  if (!started.ok) {
    if (started.existing)
      return { ok: false, status: 409, message: started.message, existing: started.existing };
    return fail(started.status === 404 ? 404 : 422, started.message);
  }
  // The name and city are a convenience: if either does not fit the listing rules, the draft still exists.
  const patch: Record<string, unknown> = { name: (r.message.split('\n')[0] ?? '').trim() };
  if (String(d.city ?? '').trim()) patch.locality = String(d.city).trim();
  await saveListing(db, email, started.id, patch, { now });
  const stamp = now.toISOString();
  await db.batch([
    db
      .prepare(
        "UPDATE submissions SET draft_listing_id = ?, status = CASE WHEN status = 'new' THEN 'in_progress' ELSE status END WHERE id = ?",
      )
      .bind(started.id, id),
    auditStatement(
      db,
      {
        email,
        action: 'update',
        entity: 'submission',
        entityId: String(id),
        diff: { draft_listing_id: [null, started.id] },
      },
      new Date(stamp),
    ),
  ]);
  return { ok: true, listingId: started.id };
}

/** Sends a reply and keeps it with the message. Nothing is stored unless the email really went out. */
export async function sendReply(
  db: D1Database,
  email: string,
  id: number,
  input: { subject?: string; body: string },
  send: Sender = sendEmail,
  now: Date = new Date(),
): Promise<Outcome> {
  const body = input.body.trim();
  if (!body) return fail(422, 'Write the reply first.');
  if (body.length > 5000) return fail(422, 'Keep the reply to 5,000 characters or fewer.');
  const r = await find(db, id);
  if (!r) return fail(404, 'That message doesn’t exist.');
  if (!r.email)
    return fail(422, 'This person didn’t leave an email, so there is nowhere to send a reply.');
  const subject =
    (input.subject ?? '').trim() || `Re: ${r.listing_name ?? 'your message to Vivafolia'}`;
  const sent = await send({ to: r.email, subject, text: body });
  if (!sent.ok) return fail(503, sent.reason);
  await db.batch([
    db
      .prepare(
        'INSERT INTO submission_replies (submission_id, body, sent_by, sent_at) VALUES (?, ?, ?, ?)',
      )
      .bind(id, body, email, now.toISOString()),
    auditStatement(
      db,
      {
        email,
        action: 'update',
        entity: 'submission',
        entityId: String(id),
        diff: { reply: [null, 'sent'] },
      },
      now,
    ),
  ]);
  return { ok: true };
}
