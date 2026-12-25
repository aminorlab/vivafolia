// POST /api/e: one visit event in, at most one Analytics Engine data point out (METRICS.md section 2).
// Nothing about the person is stored: no IP, no user agent, no ID. The country comes from Cloudflare and
// the lead days from the listing's own dates.
import { readSource, tidy, tidyPath } from '../lib/sources';
import { isBot, type BotFacts } from './bots';
import { leadDays, NO_LEAD, type LeadListing } from './lead';

export const EVENT_TYPES = [
  'visitor',
  'visit',
  'pageview',
  'impression',
  'click',
  'tab',
  'month',
  'category',
  'place',
  'no_results',
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** Events that are about one listing, and so need a published one. */
const NEEDS_LISTING: EventType[] = ['impression', 'click'];
const TAB_WORDS = ['what', 'where', 'when', 'locate'];
const MAX_BODY = 2048;

export type Verdict =
  | { kept: true }
  | { kept: false; reason: 'malformed' | 'team' | 'prefetch' | 'bot' | 'unpublished' };

export interface EventDeps {
  request: Request;
  db: D1Database;
  stats: AnalyticsEngineDataset;
  /** Staging only (COUNT_TEAM = "true"): count signed-in team members too, so there are numbers to review. */
  countTeam?: boolean;
  now?: Date;
}

/** Cloudflare's own sign-in cookie: a team member who is signed in to the admin. */
const isTeam = (request: Request) =>
  /(?:^|;\s*)CF_Authorization=/.test(request.headers.get('Cookie') ?? '');

const isPrefetch = (request: Request) =>
  /prefetch/i.test(
    `${request.headers.get('Sec-Purpose') ?? ''} ${request.headers.get('Purpose') ?? ''}`,
  );

/** 'SG' → 'SG'. Unknown (XX), Tor (T1) and anything odd → ''. */
export function visitorCountry(code: unknown): string {
  if (typeof code !== 'string') return '';
  const c = code.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(c) && c !== 'XX' && c !== 'T1' ? c : '';
}

interface Parsed {
  t: EventType;
  listingId: string;
  value: string;
  path: string;
  src: ReturnType<typeof readSource>;
}

function parse(text: string): Parsed | null {
  if (!text || text.length > MAX_BODY) return null;
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const t = EVENT_TYPES.find((x) => x === b.t);
  if (!t) return null;
  const listingId = typeof b.listing_id === 'string' ? b.listing_id.trim().slice(0, 90) : '';
  if (NEEDS_LISTING.includes(t) && !listingId) return null;
  let value = tidy(b.value);
  if (t === 'tab' && !TAB_WORDS.includes(value)) return null;
  if (['month', 'category', 'place', 'no_results'].includes(t) && !value) return null;
  if (!['tab', 'month', 'category', 'place', 'no_results'].includes(t)) value = '';
  return { t, listingId, value, path: tidyPath(b.p), src: readSource(b.src) };
}

/** The listing's facts for the lead time, but only if it is published right now. */
async function publishedListing(db: D1Database, id: string): Promise<LeadListing | null> {
  const row = await db
    .prepare(
      `SELECT l.date_status, l.change_status, l.start_date, l.end_date, l.recurrence,
              COALESCE(NULLIF(l.tz, ''), c.tz) AS tz
         FROM listings l JOIN countries c ON c.id = l.country_id
        WHERE l.id = ? AND l.status = 'published'`,
    )
    .bind(id)
    .first<LeadListing>();
  return row ?? null;
}

/** Decide whether to count one event, and write it if so. Never throws for a bad request. */
export async function recordEvent(deps: EventDeps, text: string): Promise<Verdict> {
  const { request, db, stats } = deps;
  if (!deps.countTeam && isTeam(request)) return { kept: false, reason: 'team' };
  if (isPrefetch(request)) return { kept: false, reason: 'prefetch' };
  const cf = (request as Request & { cf?: { country?: string; botManagement?: BotFacts } }).cf;
  if (isBot(request.headers.get('User-Agent'), cf?.botManagement))
    return { kept: false, reason: 'bot' };

  const e = parse(text);
  if (!e) return { kept: false, reason: 'malformed' };

  let lead = NO_LEAD;
  if (e.listingId) {
    const listing = await publishedListing(db, e.listingId);
    if (!listing) return { kept: false, reason: 'unpublished' };
    if (e.t === 'pageview') lead = leadDays(listing, deps.now);
  }

  stats.writeDataPoint({
    indexes: [e.listingId || 'site'],
    blobs: [
      e.t,
      e.listingId,
      visitorCountry(cf?.country),
      e.value,
      e.path,
      e.src.g,
      e.src.s,
      e.src.c,
      e.src.l,
    ],
    doubles: [lead],
  });
  return { kept: true };
}
