// Everything the Performance and Who's looking cards say about one listing (METRICS.md section 3). The organiser
// report reads this same function, so the report and the admin card can never disagree. It reads only the
// rollup tables, for the 30 complete days ending yesterday, and never estimates: with too little data it says so.
import { monthName } from '../lib/format';
import { occursOn } from './lead';
import { addDays, eachDay, periods, type Period } from './period';

/** Below this many page views, the audience cards are hidden (METRICS.md section 1). */
export const MIN_VIEWS = 20;
/** A country with fewer page views than this is folded into "Other". */
export const MIN_COUNTRY_VIEWS = 3;
/** The click rate is only shown once a listing has been seen this many times. */
export const MIN_SEEN_FOR_RATE = 100;

/**
 * Whole-number shares that add up to exactly 100 (largest remainder). Returns all zeros for no data.
 * Example: three equal thirds give 34, 33, 33.
 */
export function shares(counts: number[]): number[] {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total <= 0) return counts.map(() => 0);
  const exact = counts.map((c) => (c / total) * 100);
  const out = exact.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  const order = exact
    .map((e, i) => ({ i, rest: e - Math.floor(e) }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    out[i]! += 1;
    left -= 1;
  }
  return out;
}

/** 1 → '1st', 2 → '2nd', 3 → '3rd', 11 → '11th', 22 → '22nd'. */
export function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

/** Weighted median of lead days: the lower middle one when the halfway point falls between two values. */
export function medianLead(rows: { lead_days: number; n: number }[]): number | null {
  const sorted = rows.filter((r) => r.n > 0).sort((a, b) => a.lead_days - b.lead_days);
  const total = sorted.reduce((a, r) => a + r.n, 0);
  if (total === 0) return null;
  const half = Math.ceil(total / 2);
  let run = 0;
  for (const r of sorted) {
    run += r.n;
    if (run >= half) return r.lead_days;
  }
  return null;
}

interface DateFacts {
  start_date: string | null;
  end_date: string | null;
  recurrence: string | null;
  date_status: string;
}

/** How many days in [from, to] the listing is on (a repeating one counts only its repeat days). */
export function daysOn(l: DateFacts, from: string, to: string): number {
  if (l.date_status === 'tba' || (!l.start_date && !l.recurrence)) return 0;
  const start = l.start_date ?? from;
  const end = l.end_date ?? (l.recurrence ? to : (l.start_date ?? to));
  const first = start > from ? start : from;
  const last = end < to ? end : to;
  let n = 0;
  for (let d = first; d <= last; d = addDays(d, 1)) {
    if (!l.recurrence || occursOn(l.recurrence, d)) n++;
  }
  return n;
}

const monthStart = (ym: string) => `${ym}-01`;
const monthEnd = (ym: string) => {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};

/**
 * The comparison month (METRICS.md 3.8): of the 60 days after the report's last day, the calendar month in which
 * the listing has the most days; the earlier month when tied. null when it has no day in that window.
 */
export function comparisonMonth(l: DateFacts, lastDay: string): string | null {
  const from = addDays(lastDay, 1);
  const to = addDays(lastDay, 60);
  const days = new Map<string, number>();
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const ym = d.slice(0, 7);
    if (!days.has(ym)) days.set(ym, daysOn(l, d, monthEnd(ym) < to ? monthEnd(ym) : to));
  }
  let best: string | null = null;
  for (const [ym, n] of [...days].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
    if (n > 0 && (best === null || n > days.get(best)!)) best = ym;
  }
  return best;
}

export interface CountryShare {
  /** 'Australia', or 'Other' */
  name: string;
  /** whole-number percent; the rows add up to 100 */
  pct: number;
  /** bar length, as a percent of the largest row */
  width: number;
  /** how many countries are folded into an 'Other' row (0 for a real country) */
  folded: number;
}

export interface ListingStats {
  period: Period;
  seen: number;
  views: number;
  clicks: number;
  /** the official site's host, without www. */
  domain: string;
  /** '1.3%', or null while the listing has been seen fewer than 100 times */
  clickRate: string | null;
  daily: { day: string; n: number }[];
  /** the busiest day (the earlier one when tied); null while there are no views */
  peak: { day: string; n: number } | null;
  /** 'Ranks 6th of 14 Singapore listings in December', or null when it doesn't apply */
  ranking: string | null;
  /** The report's wording: 'The most viewed of 14 Singapore listings in December.' or 'Ranks 6th of …' */
  rankingReport: string | null;
  /** festivals only: its own views plus its events' views */
  withEvents: { events: number; views: number } | null;
  /** null when there are fewer than 20 page views */
  audience: {
    /** whole percent of page views from outside the listing's country, null if no country is known */
    abroad: number | null;
    countries: CountryShare[];
    /** median days before it starts, null when no view had a lead time */
    median: number | null;
    /** how far ahead they look, in four steps; empty when no view had a lead time */
    buckets: LeadBucket[];
    /** true when fewer than half look in the last week before it starts: 'most find it while planning' */
    planning: boolean;
  } | null;
  /** up to four phrases people searched, or null when fewer than two qualify */
  searches: string[] | null;
  /** the last day the Google data covers ('2026-11-26'), for "Based on Google data up to …" */
  searchesUpTo: string | null;
}

export interface LeadBucket {
  label: string;
  pct: number;
  /** bar length, as a percent of the largest step */
  width: number;
}

const BUCKETS: [string, number, number][] = [
  ['On now / this week', 0, 7],
  ['1–4 weeks', 8, 28],
  ['1–3 months', 29, 90],
  ['3+ months', 91, 365],
];

/** Page views that had a lead time, in the four steps of METRICS.md 3.6 (shares add to 100). */
export function leadBuckets(rows: { lead_days: number; n: number }[]): LeadBucket[] {
  const counts = BUCKETS.map(([, lo, hi]) =>
    rows.filter((r) => r.lead_days >= lo && r.lead_days <= hi).reduce((a, r) => a + r.n, 0),
  );
  if (counts.every((c) => c === 0)) return [];
  const pct = shares(counts);
  const widest = Math.max(1, ...pct);
  return BUCKETS.map(([label], i) => ({
    label,
    pct: pct[i]!,
    width: Math.round((pct[i]! / widest) * 100),
  }));
}

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
const countryName = (code: string) => {
  try {
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
};

export const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

interface ListingRow extends DateFacts {
  id: string;
  kind: string;
  country_id: string;
  official_url: string;
  change_status: string;
}

/** The numbers for one listing, or null if it doesn't exist. */
export async function loadListingStats(
  db: D1Database,
  id: string,
  now: Date = new Date(),
): Promise<ListingStats | null> {
  const listing = await db
    .prepare(
      `SELECT id, kind, country_id, official_url, change_status, date_status, start_date, end_date, recurrence
         FROM listings WHERE id = ?`,
    )
    .bind(id)
    .first<ListingRow>();
  if (!listing) return null;
  const { current: p } = periods(now);

  const [totals, perDay, countries, leads, terms, upTo, events] = await Promise.all([
    db
      .prepare(
        `SELECT metric, SUM(n) AS n FROM stats_daily WHERE listing_id = ? AND day BETWEEN ? AND ? GROUP BY metric`,
      )
      .bind(id, p.from, p.to)
      .all<{ metric: string; n: number }>(),
    db
      .prepare(
        `SELECT day, SUM(n) AS n FROM stats_daily WHERE listing_id = ? AND metric = 'pageview' AND day BETWEEN ? AND ? GROUP BY day`,
      )
      .bind(id, p.from, p.to)
      .all<{ day: string; n: number }>(),
    db
      .prepare(
        `SELECT visitor_country AS country, SUM(n) AS n FROM stats_daily
          WHERE listing_id = ? AND metric = 'pageview' AND visitor_country <> '' AND day BETWEEN ? AND ?
          GROUP BY visitor_country`,
      )
      .bind(id, p.from, p.to)
      .all<{ country: string; n: number }>(),
    db
      .prepare(
        `SELECT lead_days, SUM(n) AS n FROM lead_daily WHERE listing_id = ? AND day BETWEEN ? AND ? GROUP BY lead_days`,
      )
      .bind(id, p.from, p.to)
      .all<{ lead_days: number; n: number }>(),
    db
      .prepare(
        `SELECT query, SUM(clicks) AS clicks FROM search_terms
          WHERE listing_id = ? AND week >= (SELECT date(MAX(week), '-21 days') FROM search_terms WHERE listing_id = ?)
          GROUP BY query HAVING SUM(clicks) >= 2 ORDER BY clicks DESC, query LIMIT 4`,
      )
      .bind(id, id)
      .all<{ query: string; clicks: number }>(),
    db
      .prepare("SELECT date(MAX(week), '+6 days') AS day FROM search_terms WHERE listing_id = ?")
      .bind(id)
      .first<{ day: string | null }>(),
    listing.kind === 'festival'
      ? db
          .prepare(
            `SELECT COUNT(DISTINCT l.id) AS events, COALESCE(SUM(s.n), 0) AS views
               FROM listings l
               LEFT JOIN stats_daily s ON s.listing_id = l.id AND s.metric = 'pageview' AND s.day BETWEEN ? AND ?
              WHERE l.festival_id = ? AND l.status = 'published'`,
          )
          .bind(p.from, p.to, id)
          .first<{ events: number; views: number }>()
      : Promise.resolve(null),
  ]);

  const metric = (m: string) => totals.results.find((r) => r.metric === m)?.n ?? 0;
  const seen = metric('impression');
  const views = metric('pageview');
  const clicks = metric('click');

  const byDay = new Map(perDay.results.map((r) => [r.day, r.n]));
  const daily = eachDay(p).map((day) => ({ day, n: byDay.get(day) ?? 0 }));
  let peak: ListingStats['peak'] = null;
  for (const d of daily) if (d.n > 0 && (!peak || d.n > peak.n)) peak = d;

  // Audience: needs enough views, and leaves unknown countries out of every percentage.
  let audience: ListingStats['audience'] = null;
  if (views >= MIN_VIEWS) {
    const home = listing.country_id.toUpperCase();
    const known = countries.results.reduce((a, r) => a + r.n, 0);
    const abroad = countries.results.filter((r) => r.country !== home).reduce((a, r) => a + r.n, 0);
    const sorted = [...countries.results].sort(
      (a, b) => b.n - a.n || a.country.localeCompare(b.country),
    );
    const big = sorted.filter((r) => r.n >= MIN_COUNTRY_VIEWS);
    const top = big.slice(0, 4);
    const rest = sorted.filter((r) => !top.includes(r));
    const rows = top.map((r) => ({ name: countryName(r.country), n: r.n, folded: 0 }));
    if (rest.length) {
      rows.push({ name: 'Other', n: rest.reduce((a, r) => a + r.n, 0), folded: rest.length });
    }
    const pct = shares(rows.map((r) => r.n));
    const widest = Math.max(1, ...pct);
    audience = {
      abroad: known > 0 ? Math.round((abroad / known) * 100) : null,
      countries: rows.map((r, i) => ({
        name: r.name,
        pct: pct[i]!,
        width: Math.round((pct[i]! / widest) * 100),
        folded: r.folded,
      })),
      median: medianLead(leads.results.map((r) => ({ lead_days: r.lead_days, n: r.n }))),
      buckets: leadBuckets(leads.results),
      planning: (leadBuckets(leads.results)[0]?.pct ?? 100) < 50,
    };
  }

  return {
    period: p,
    seen,
    views,
    clicks,
    domain: hostOf(listing.official_url),
    clickRate: seen >= MIN_SEEN_FOR_RATE ? `${((clicks / seen) * 100).toFixed(1)}%` : null,
    daily,
    peak,
    ...(await rankingLines(db, listing, p)),
    withEvents:
      events && events.events > 0 ? { events: events.events, views: views + events.views } : null,
    audience,
    searches: terms.results.length >= 2 ? terms.results.map((t) => t.query) : null,
    searchesUpTo: terms.results.length >= 2 ? (upTo?.day ?? null) : null,
  };
}

/** "Ranks 6th of 14 Singapore listings in December" (the admin wording; the report says "most viewed" for 1st). */
async function rankingLines(
  db: D1Database,
  l: ListingRow,
  p: Period,
): Promise<{ ranking: string | null; rankingReport: string | null }> {
  const none = { ranking: null, rankingReport: null };
  const ym = comparisonMonth(l, p.to);
  if (!ym) return none;
  const [all, views, country] = await Promise.all([
    db
      .prepare(
        `SELECT id, date_status, start_date, end_date, recurrence FROM listings
          WHERE status = 'published' AND country_id = ?`,
      )
      .bind(l.country_id)
      .all<DateFacts & { id: string }>(),
    db
      .prepare(
        `SELECT listing_id, SUM(n) AS n FROM stats_daily
          WHERE metric = 'pageview' AND listing_id <> '' AND day BETWEEN ? AND ? GROUP BY listing_id`,
      )
      .bind(p.from, p.to)
      .all<{ listing_id: string; n: number }>(),
    db
      .prepare('SELECT name FROM countries WHERE id = ?')
      .bind(l.country_id)
      .first<{ name: string }>(),
  ]);
  const from = monthStart(ym);
  const to = monthEnd(ym);
  const group = all.results.filter((x) => x.id === l.id || daysOn(x, from, to) > 0);
  if (!group.some((x) => x.id === l.id)) group.push({ ...l });
  if (group.length < 5) return none;
  const n = new Map(views.results.map((r) => [r.listing_id, r.n]));
  const mine = n.get(l.id) ?? 0;
  const rank = 1 + group.filter((x) => x.id !== l.id && (n.get(x.id) ?? 0) > mine).length;
  const month = monthName(Number(ym.slice(5, 7)));
  const where = `${group.length} ${country?.name ?? ''} listings in ${month}`;
  return {
    ranking: `Ranks ${ordinal(rank)} of ${where}`,
    rankingReport:
      rank === 1 ? `The most viewed of ${where}.` : `Ranks ${ordinal(rank)} of ${where}.`,
  };
}
