// The organiser report (ADMIN.md, Admin screens 11; METRICS.md; prototype/report.html). A private link, no login,
// that shows one listing's last 30 days. Every number comes from loadListingStats(), the same function behind the
// admin's Performance and Who's looking cards, so the report and the card can never disagree.
import { formatDateLong, formatDateShort, formatTimeRange } from './format';
import { mapLink } from './maps';
import { loadSettings } from './admin/settings';
import { loadListingStats, type ListingStats } from '../stats/listing-stats';

/** How long a new report link lasts when Settings has no number saved. */
export const REPORT_DAYS = 30;
/** A link made in the last day is handed out again, so pressing Copy twice doesn't pile up links. */
const REUSE_MS = 24 * 3_600_000;

/** 32 random bytes as 43 URL-safe characters: long enough that nobody can guess one. */
export function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

export const isToken = (value: string): boolean => /^[A-Za-z0-9_-]{22,64}$/.test(value);

export interface ReportLink {
  token: string;
  expires_at: string;
}

/** A link for this listing that lasts the number of days in Settings (30 to start with): the latest one if it is under a day old, else a new one. */
export async function reportLinkFor(
  db: D1Database,
  listingId: string,
  email: string,
  now: Date = new Date(),
): Promise<ReportLink | 'missing' | 'unpublished'> {
  const listing = await db
    .prepare('SELECT status FROM listings WHERE id = ?')
    .bind(listingId)
    .first<{ status: string }>();
  if (!listing) return 'missing';
  // The report shows the live listing, so there is nothing to send until it is published.
  if (listing.status !== 'published') return 'unpublished';

  const recent = await db
    .prepare(
      `SELECT token, expires_at FROM report_links
        WHERE listing_id = ? AND created_at >= ? AND expires_at > ?
        ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(listingId, new Date(now.getTime() - REUSE_MS).toISOString(), now.toISOString())
    .first<ReportLink>();
  if (recent) return recent;

  const days = (await loadSettings(db)).report_link_days;

  const link = {
    token: newToken(),
    expires_at: new Date(now.getTime() + days * 86_400_000).toISOString(),
  };
  await db
    .prepare(
      'INSERT INTO report_links (token, listing_id, created_by, created_at, expires_at) VALUES (?,?,?,?,?)',
    )
    .bind(link.token, listingId, email, now.toISOString(), link.expires_at)
    .run();
  return link;
}

export interface ReportEvent {
  id: string;
  name: string;
  when: string;
  views: number;
  clicks: number;
}

export interface Report {
  listingId: string;
  name: string;
  claimed: boolean;
  /** 'Holiday light-up' */
  typeLabel: string;
  oneLine: string;
  category: { bg: string; svg: string } | null;
  tile: { month: string; day: string };
  /** '17 Nov 2026 – 3 Jan 2027 · Orchard Road · Free', in parts so the map link can sit among them */
  facts: { text: string }[];
  mapUrl: string | null;
  officialUrl: string;
  stats: ListingStats;
  events: ReportEvent[];
  /** 'christmas.orchardroad.org', the primary source, and the newest check of any source */
  checkedDomain: string;
  checkedOn: string | null;
  expiresAt: string;
}

interface Row {
  id: string;
  kind: string;
  name: string;
  type_label: string;
  one_line: string;
  category_id: string | null;
  location_scope: 'country' | 'area' | 'address';
  venue_name: string;
  street: string;
  postal_code: string;
  locality: string;
  admin_area: string;
  country_name: string;
  latitude: number | null;
  longitude: number | null;
  map_url: string;
  date_status: string;
  start_date: string | null;
  end_date: string | null;
  usually_text: string | null;
  cost_text: string;
  official_url: string;
  claimed_at: string | null;
  times_mode: string;
  token_expires: string;
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** What a report link shows, or null when the link is unknown, expired, or its listing isn't published. */
export async function loadReport(
  db: D1Database,
  token: string,
  now: Date = new Date(),
): Promise<Report | null> {
  if (!isToken(token)) return null;
  const row = await db
    .prepare(
      `SELECT l.id, l.kind, l.name, l.type_label, l.one_line, l.category_id, l.location_scope, l.venue_name,
              l.street, l.postal_code, l.locality, l.admin_area, c.name AS country_name, l.latitude, l.longitude, l.map_url,
              l.date_status, l.start_date, l.end_date, s.usually_text, l.cost_text, l.official_url,
              l.claimed_at, l.times_mode, r.expires_at AS token_expires
         FROM report_links r
         JOIN listings l ON l.id = r.listing_id
         JOIN countries c ON c.id = l.country_id
         LEFT JOIN series s ON s.id = l.series_id
        WHERE r.token = ? AND r.expires_at > ? AND l.status = 'published'`,
    )
    .bind(token, now.toISOString())
    .first<Row>();
  if (!row) return null;

  const stats = await loadListingStats(db, row.id, now);
  if (!stats) return null;

  const [category, times, events, source] = await Promise.all([
    row.category_id
      ? db
          .prepare('SELECT bg, svg FROM categories WHERE id = ?')
          .bind(row.category_id)
          .first<{ bg: string; svg: string }>()
      : Promise.resolve(null),
    db
      .prepare(
        'SELECT start_time, end_time FROM listing_times WHERE listing_id = ? ORDER BY sort, id',
      )
      .bind(row.id)
      .all<{ start_time: string; end_time: string | null }>(),
    row.kind === 'festival'
      ? db
          .prepare(
            `SELECT l.id, l.name, l.start_date, l.end_date,
                    COALESCE(SUM(CASE WHEN s.metric = 'pageview' THEN s.n END), 0) AS views,
                    COALESCE(SUM(CASE WHEN s.metric = 'click' THEN s.n END), 0) AS clicks
               FROM listings l
               LEFT JOIN stats_daily s ON s.listing_id = l.id AND s.day BETWEEN ? AND ?
              WHERE l.festival_id = ? AND l.status = 'published'
              GROUP BY l.id ORDER BY l.start_date IS NULL, l.start_date, l.name`,
          )
          .bind(stats.period.from, stats.period.to, row.id)
          .all<{
            id: string;
            name: string;
            start_date: string | null;
            end_date: string | null;
            views: number;
            clicks: number;
          }>()
      : Promise.resolve({ results: [] }),
    db
      .prepare(
        `SELECT (SELECT domain FROM listing_sources WHERE listing_id = ? ORDER BY is_primary DESC, id LIMIT 1) AS domain,
                (SELECT MAX(last_checked) FROM listing_sources WHERE listing_id = ?) AS checked`,
      )
      .bind(row.id, row.id)
      .first<{ domain: string | null; checked: string | null }>(),
  ]);

  const place =
    row.location_scope === 'country'
      ? `Across ${row.country_name}`
      : [row.locality || row.venue_name, row.admin_area]
          .filter((p, i, all) => p && all.indexOf(p) === i)
          .join(', ');
  const when = row.start_date
    ? row.end_date && row.end_date !== row.start_date
      ? `${formatDateLong(row.start_date)} – ${formatDateLong(row.end_date)}`
      : formatDateLong(row.start_date)
    : (row.usually_text ?? 'Dates not announced yet');
  const first = times.results[0];
  const oneTime =
    times.results.length === 1 && first && row.times_mode !== 'all_day'
      ? formatTimeRange(first.start_time, first.end_time)
      : '';
  const month = row.start_date ? Number(row.start_date.slice(5, 7)) : 0;

  return {
    listingId: row.id,
    name: row.name,
    claimed: !!row.claimed_at,
    typeLabel: row.type_label,
    oneLine: row.one_line,
    category,
    tile: {
      month: month ? MONTHS[month - 1]! : '',
      day: row.start_date ? String(Number(row.start_date.slice(8, 10))) : 'TBA',
    },
    facts: [
      { text: row.date_status === 'expected' ? `Expected ${when}` : when },
      ...(oneTime ? [{ text: oneTime }] : []),
      ...(place ? [{ text: place }] : []),
      ...(row.cost_text ? [{ text: row.cost_text }] : []),
    ],
    mapUrl: mapLink({
      location_scope: row.location_scope,
      map_url: row.map_url,
      latitude: row.latitude,
      longitude: row.longitude,
      venue_name: row.venue_name,
      street: row.street,
      locality: row.locality,
      admin_area: row.admin_area,
      postal_code: row.postal_code,
      country_name: row.country_name,
    }),
    officialUrl: row.official_url,
    stats,
    events: events.results.map((e) => ({
      id: e.id,
      name: e.name,
      when: e.start_date ? formatDateShort(e.start_date, e.end_date) : 'Dates not announced yet',
      views: e.views,
      clicks: e.clicks,
    })),
    checkedDomain: source?.domain ?? '',
    checkedOn: source?.checked ?? null,
    expiresAt: row.token_expires,
  };
}
