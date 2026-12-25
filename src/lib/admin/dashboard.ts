// The numbers on the admin Dashboard (ADMIN.md, Admin screens 1; prototype/admin/index.html).
// Visit numbers come only from the nightly rollup tables (METRICS.md section 1): the last 30 complete UTC days
// ending yesterday, against the 30 before. Nothing is estimated: a number with no data behind it is null, and the
// page shows "—".
import { FORM_NAME, listMessages } from './inbox';
import { queryListings, type TableRow } from './listings-table';
import { dueCount } from './freshness';

const DAY_MS = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export interface Period {
  /** first and last day, 'YYYY-MM-DD' */
  from: string;
  to: string;
}

/** 30 complete days ending yesterday, and the 30 before them. */
export function periods(now: Date): { current: Period; previous: Period } {
  const today = Date.parse(isoDay(now.getTime()));
  return {
    current: { from: isoDay(today - 30 * DAY_MS), to: isoDay(today - DAY_MS) },
    previous: { from: isoDay(today - 60 * DAY_MS), to: isoDay(today - 31 * DAY_MS) },
  };
}

/** '+22%', '−5%', '0%'. Hidden (null) when the earlier period had fewer than 50, because small numbers swing wildly. */
export function changeLabel(current: number, previous: number): string | null {
  if (previous < 50) return null;
  const pct = Math.round(((current - previous) / previous) * 100);
  return pct > 0 ? `+${pct}%` : pct < 0 ? `−${Math.abs(pct)}%` : '0%';
}

/** 'Good morning' / 'Good afternoon' / 'Good evening' by the clock in Singapore. */
export function greeting(now: Date): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Singapore' })
      .format(now)
      .slice(0, 2),
  );
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

/** 'Saturday, 28 November 2026' (Singapore's calendar). */
export function longDate(now: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Singapore',
  }).format(now);
}

/** 'just now', '5 minutes ago', '2 hours ago', 'yesterday', '3 days ago', then the date. */
export function ago(iso: string, now: Date): string {
  const mins = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 60_000));
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins} minutes ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(Date.parse(iso)));
}

const dayLabel = (date: string) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );

export interface DueItem {
  id: string;
  name: string;
  where: string;
  reason: string;
}
export interface NextEdition {
  id: string;
  name: string;
  detail: string;
}
export interface InboxItem {
  id: number;
  label: string;
  when: string;
  title: string;
  who: string;
  via: string;
}
export interface Coverage {
  id: string;
  name: string;
  count: number;
  soon: number;
}
export interface Dashboard {
  period: Period;
  /** Page views, whole site. `null` = the rollup has no rows for the period yet. */
  views: { total: number | null; change: string | null };
  published: { total: number; thisWeek: number };
  drafts: { total: number; nextEditions: number };
  due: { total: number; soon: number; top: DueItem[] };
  inbox: { total: number; recent: number; latest: InboxItem[] };
  nextEditions: NextEdition[];
  clicks: {
    total: number | null;
    change: string | null;
    /** one number per day of the period, oldest first */
    daily: number[];
    top: { id: string; name: string; n: number }[];
  };
  coverage: Coverage[];
}

async function sumOf(db: D1Database, metric: string, p: Period): Promise<number | null> {
  const row = await db
    .prepare(
      'SELECT COUNT(*) AS rows, COALESCE(SUM(n), 0) AS total FROM stats_daily WHERE metric = ? AND day BETWEEN ? AND ?',
    )
    .bind(metric, p.from, p.to)
    .first<{ rows: number; total: number }>();
  return row && row.rows > 0 ? row.total : null;
}

const whereOf = (r: TableRow) =>
  [r.country_name, r.venue_name || r.locality].filter(Boolean).join(' · ');

export async function loadDashboard(db: D1Database, now: Date = new Date()): Promise<Dashboard> {
  const { current, previous } = periods(now);
  const today = isoDay(now.getTime());
  const weekAgo = new Date(now.getTime() - 7 * DAY_MS).toISOString();
  const in30 = isoDay(now.getTime() + 30 * DAY_MS);
  const in90 = isoDay(now.getTime() + 90 * DAY_MS);

  const [
    views,
    viewsBefore,
    clicks,
    clicksBefore,
    counts,
    nextEds,
    dueTotal,
    dueSoon,
    dueRows,
    inbox,
    daily,
    topClicks,
    ended,
    coverage,
  ] = await Promise.all([
    sumOf(db, 'pageview', current),
    sumOf(db, 'pageview', previous),
    sumOf(db, 'click', current),
    sumOf(db, 'click', previous),
    db
      .prepare(
        `SELECT SUM(status = 'published') AS published,
                SUM(status = 'published' AND published_at >= ?) AS this_week,
                SUM(status = 'draft') AS drafts
           FROM listings`,
      )
      .bind(weekAgo)
      .first<{ published: number | null; this_week: number | null; drafts: number | null }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM listings l
          WHERE l.status = 'draft' AND l.series_id IS NOT NULL
            AND EXISTS (SELECT 1 FROM listings p WHERE p.series_id = l.series_id AND p.edition_year < l.edition_year)`,
      )
      .first<{ n: number }>(),
    dueCount(db),
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM v_listing_freshness
          WHERE recheck_reason IS NOT NULL AND days_to_start BETWEEN 0 AND 14`,
      )
      .first<{ n: number }>(),
    queryListings(db, { q: '', country: '', status: '', kind: '', month: 0, due: true, page: 1 }),
    listMessages(db, { status: 'new' }, now),
    db
      .prepare(
        'SELECT day, SUM(n) AS n FROM stats_daily WHERE metric = ? AND day BETWEEN ? AND ? GROUP BY day',
      )
      .bind('click', current.from, current.to)
      .all<{ day: string; n: number }>(),
    db
      .prepare(
        `SELECT s.listing_id AS id, l.name, SUM(s.n) AS n
           FROM stats_daily s JOIN listings l ON l.id = s.listing_id
          WHERE s.metric = 'click' AND s.day BETWEEN ? AND ?
          GROUP BY s.listing_id ORDER BY n DESC, l.name LIMIT 3`,
      )
      .bind(current.from, current.to)
      .all<{ id: string; name: string; n: number }>(),
    db
      .prepare(
        `SELECT id, name, date_pattern, usually_text, ended FROM (
           SELECT l.id, l.name, s.date_pattern, s.usually_text,
                  (SELECT MAX(COALESCE(p.end_date, p.start_date)) FROM listings p
                    WHERE p.series_id = l.series_id AND p.edition_year < l.edition_year) AS ended
             FROM listings l JOIN series s ON s.id = l.series_id
            WHERE l.status = 'draft' AND l.date_status <> 'confirmed'
         ) WHERE ended IS NOT NULL AND ended < ? ORDER BY ended DESC, name LIMIT 5`,
      )
      .bind(today)
      .all<{
        id: string;
        name: string;
        date_pattern: string;
        usually_text: string;
        ended: string;
      }>(),
    db
      .prepare(
        `SELECT c.id, c.name, COUNT(l.id) AS count, COALESCE(SUM(l.start_date <= ?), 0) AS soon
           FROM countries c
           LEFT JOIN listings l ON l.country_id = c.id AND l.status = 'published'
             AND l.start_date IS NOT NULL AND l.start_date <= ? AND COALESCE(l.end_date, l.start_date) >= ?
          WHERE c.is_live = 1 OR c.coming_soon = 1
          GROUP BY c.id ORDER BY count DESC, c.name`,
      )
      .bind(in30, in90, today)
      .all<Coverage>(),
  ]);

  const byDay = new Map(daily.results.map((r) => [r.day, r.n]));
  const days = Array.from({ length: 30 }, (_, i) => isoDay(Date.parse(current.from) + i * DAY_MS));

  return {
    period: current,
    views: {
      total: views,
      change: views !== null && viewsBefore !== null ? changeLabel(views, viewsBefore) : null,
    },
    published: { total: counts?.published ?? 0, thisWeek: counts?.this_week ?? 0 },
    drafts: { total: counts?.drafts ?? 0, nextEditions: nextEds?.n ?? 0 },
    due: {
      total: dueTotal,
      soon: dueSoon?.n ?? 0,
      top: dueRows.rows.slice(0, 5).map((r) => ({
        id: r.id,
        name: r.name,
        where: whereOf(r),
        reason: r.recheck_reason ?? '',
      })),
    },
    inbox: {
      total: inbox.counts.new,
      recent: inbox.messages.filter((m) => Date.parse(m.created_at) >= now.getTime() - DAY_MS)
        .length,
      latest: inbox.messages.slice(0, 3).map((m) => ({
        id: m.id,
        label: m.typeLabel.toUpperCase(),
        when: ago(m.created_at, now),
        title: m.title,
        who: m.who,
        via: `via ${FORM_NAME[m.type]}`,
      })),
    },
    nextEditions: ended.results.map((r) => ({
      id: r.id,
      name: r.name,
      detail: `Ended ${dayLabel(r.ended)} · ${
        r.date_pattern === 'announced'
          ? `organiser announces: “${r.usually_text}”`
          : r.date_pattern === 'calendar'
            ? 'waiting for official dates'
            : 'dates need confirming'
      }`,
    })),
    clicks: {
      total: clicks,
      change: clicks !== null && clicksBefore !== null ? changeLabel(clicks, clicksBefore) : null,
      daily: days.map((d) => byDay.get(d) ?? 0),
      top: topClicks.results,
    },
    coverage: coverage.results,
  };
}
