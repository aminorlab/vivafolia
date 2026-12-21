// The admin Listings table: what the URL asks for (search, filters, page) and the queries that answer it.
// Drafts, published and archived listings all show here, in any country, live or hidden.

export const PAGE_SIZE = 15;

export const STATUSES = ['draft', 'published', 'archived'] as const;
export const KINDS = ['festival', 'event'] as const;

type Status = (typeof STATUSES)[number];

export interface TableQuery {
  q: string;
  country: string; // country id ('sg') or ''
  status: Status | '';
  kind: (typeof KINDS)[number] | '';
  month: number; // 1 to 12, or 0 for any
  due: boolean; // only listings that need a re-check
  page: number; // 1-based
}

/** Reads the URL's query string; anything unrecognised is ignored rather than rejected. */
export function parseTableQuery(
  params: URLSearchParams,
  forcedKind?: TableQuery['kind'],
): TableQuery {
  const pick = <T extends string>(value: string | null, allowed: readonly T[]): T | '' =>
    allowed.includes(value as T) ? (value as T) : '';
  const num = (value: string | null, min: number, max: number): number => {
    const n = Number(value);
    return Number.isInteger(n) && n >= min && n <= max ? n : 0;
  };
  const country = (params.get('country') ?? '').toLowerCase();
  return {
    q: (params.get('q') ?? '').trim().slice(0, 100),
    country: /^[a-z]{2}$/.test(country) ? country : '',
    status: pick(params.get('status'), STATUSES),
    kind: forcedKind ?? pick(params.get('kind'), KINDS),
    month: num(params.get('month'), 1, 12),
    due: params.get('due') === '1',
    page: Math.max(1, num(params.get('page'), 1, 100_000)),
  };
}

export interface TableRow {
  id: string;
  name: string;
  kind: 'festival' | 'event';
  status: Status;
  country_id: string;
  country_name: string;
  country_live: number;
  type_label: string;
  series_id: string | null;
  festival_name: string | null;
  recurrence: string | null;
  venue_name: string;
  locality: string;
  location_scope: 'country' | 'area' | 'address';
  date_status: 'confirmed' | 'expected' | 'tba';
  start_date: string | null;
  end_date: string | null;
  month_hint: number | null;
  usually_text: string | null;
  change_status: 'none' | 'postponed' | 'cancelled';
  /** Why it needs a re-check ('Starts in 26 days'), or null when it doesn't. */
  recheck_reason: string | null;
  /** Days since any source was checked; null when never. */
  days_since_check: number | null;
}

export interface TablePage {
  rows: TableRow[];
  total: number;
  page: number;
  pages: number;
  from: number; // 1-based position of the first row shown; 0 when empty
  to: number;
}

export { PLACEHOLDER_NAME } from './listing-input';

const FROM = `FROM listings l
  JOIN countries c ON c.id = l.country_id
  LEFT JOIN series s ON s.id = l.series_id
  LEFT JOIN listings f ON f.id = l.festival_id
  LEFT JOIN v_listing_freshness fr ON fr.id = l.id`;

function likePattern(text: string): string {
  return '%' + text.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
}

function buildWhere(
  q: TableQuery,
  skip: 'status' | 'kind' | 'due' | '',
): { clause: string; args: (string | number)[] } {
  const where: string[] = [];
  const args: (string | number)[] = [];

  if (q.q) {
    const p = likePattern(q.q);
    where.push(
      `(l.name LIKE ? ESCAPE '\\' OR l.id LIKE ? ESCAPE '\\' OR l.locality LIKE ? ESCAPE '\\' OR l.venue_name LIKE ? ESCAPE '\\')`,
    );
    args.push(p, p, p, p);
  }
  if (q.country) {
    where.push('l.country_id = ?');
    args.push(q.country);
  }
  if (skip !== 'status' && q.status) {
    where.push('l.status = ?');
    args.push(q.status);
  }
  if (skip !== 'kind' && q.kind) {
    where.push('l.kind = ?');
    args.push(q.kind);
  }
  if (skip !== 'due' && q.due) where.push('fr.recheck_reason IS NOT NULL');
  if (q.month) {
    // The month it happens in, or the month it usually happens in while dates are still to come.
    where.push(
      `COALESCE(CAST(strftime('%m', l.start_date) AS INTEGER), COALESCE(l.typical_month, s.usual_month)) = ?`,
    );
    args.push(q.month);
  }
  return { clause: where.length ? 'WHERE ' + where.join(' AND ') : '', args };
}

export async function queryListings(db: D1Database, q: TableQuery): Promise<TablePage> {
  const { clause, args } = buildWhere(q, '');

  const count = await db
    .prepare(`SELECT COUNT(*) AS n ${FROM} ${clause}`)
    .bind(...args)
    .first<{ n: number }>();
  const total = count?.n ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(q.page, pages);

  // Soonest first; listings without dates last; the name and id keep the order stable.
  const { results } = await db
    .prepare(
      `SELECT l.id, l.name, l.kind, l.status, l.country_id, c.name AS country_name, c.is_live AS country_live,
              l.type_label, l.series_id, f.name AS festival_name, l.recurrence, l.venue_name,
              l.locality, l.location_scope, l.date_status, l.start_date, l.end_date,
              COALESCE(l.typical_month, s.usual_month) AS month_hint, s.usually_text,
              l.change_status, fr.recheck_reason, fr.days_since_check
       ${FROM} ${clause}
       ORDER BY l.start_date IS NULL, l.start_date, l.name COLLATE NOCASE, l.id
       LIMIT ? OFFSET ?`,
    )
    .bind(...args, PAGE_SIZE, (page - 1) * PAGE_SIZE)
    .all<TableRow>();

  return {
    rows: results,
    total,
    page,
    pages,
    from: total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1,
    to: Math.min(total, page * PAGE_SIZE),
  };
}

/** Counts for the status tabs, respecting every other filter. */
export async function statusCounts(
  db: D1Database,
  q: TableQuery,
): Promise<Record<'all' | Status, number>> {
  const { clause, args } = buildWhere(q, 'status');
  const { results } = await db
    .prepare(`SELECT l.status AS status, COUNT(*) AS n ${FROM} ${clause} GROUP BY l.status`)
    .bind(...args)
    .all<{ status: Status; n: number }>();
  const out = { all: 0, draft: 0, published: 0, archived: 0 };
  for (const r of results) {
    out[r.status] = r.n;
    out.all += r.n;
  }
  return out;
}

/** How many listings need a re-check, respecting every other filter (for the "Needs re-check · n" button). */
export async function dueInView(db: D1Database, q: TableQuery): Promise<number> {
  const { clause, args } = buildWhere(q, 'due');
  const sql = `SELECT COUNT(*) AS n ${FROM} ${clause ? clause + ' AND' : 'WHERE'} fr.recheck_reason IS NOT NULL`;
  const row = await db
    .prepare(sql)
    .bind(...args)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export interface CountryOption {
  id: string;
  name: string;
}

/** Countries that have at least one listing, for the filter. */
export async function countriesWithListings(db: D1Database): Promise<CountryOption[]> {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.name FROM countries c
       WHERE EXISTS (SELECT 1 FROM listings l WHERE l.country_id = c.id) ORDER BY c.name`,
    )
    .all<CountryOption>();
  return results;
}

/** Counts for the All / Festivals / Events switch, respecting every other filter. */
export async function kindCounts(
  db: D1Database,
  q: TableQuery,
): Promise<Record<'all' | 'festival' | 'event', number>> {
  const { clause, args } = buildWhere(q, 'kind');
  const { results } = await db
    .prepare(`SELECT l.kind AS kind, COUNT(*) AS n ${FROM} ${clause} GROUP BY l.kind`)
    .bind(...args)
    .all<{ kind: 'festival' | 'event'; n: number }>();
  const out = { all: 0, festival: 0, event: 0 };
  for (const r of results) {
    out[r.kind] = r.n;
    out.all += r.n;
  }
  return out;
}

const DAYS: Record<string, string> = {
  MO: 'Mon',
  TU: 'Tue',
  WE: 'Wed',
  TH: 'Thu',
  FR: 'Fri',
  SA: 'Sat',
  SU: 'Sun',
};

/** 'FREQ=WEEKLY;BYDAY=FR,SA' as 'Every Fri & Sat'; other rules as 'Repeats'. */
export function recurrenceText(rule: string | null): string {
  if (!rule) return '';
  const rules = new Map(rule.split(';').map((p) => p.split('=') as [string, string]));
  const days = (rules.get('BYDAY') ?? '')
    .split(',')
    .map((d) => DAYS[d.replace(/^[-+\d]+/, '')])
    .filter(Boolean);
  if (rules.get('FREQ') === 'WEEKLY' && days.length) return 'Every ' + days.join(' & ');
  if (rules.get('FREQ') === 'DAILY') return 'Every day';
  const nth = /^(-?\d)([A-Z]{2})$/.exec(rules.get('BYDAY') ?? '');
  if (rules.get('FREQ') === 'MONTHLY' && nth && DAYS[nth[2]!]) {
    const word = (
      { '1': '1st', '2': '2nd', '3': '3rd', '4': '4th', '-1': 'last' } as Record<string, string>
    )[nth[1]!];
    if (word) return `Every ${word} ${DAYS[nth[2]!]}`;
  }
  return 'Repeats';
}

/** Totals for the sidebar: how many festivals and events there are in all. */
export async function sidebarCounts(db: D1Database): Promise<{ festival: number; event: number }> {
  const { results } = await db
    .prepare('SELECT kind, COUNT(*) AS n FROM listings GROUP BY kind')
    .all<{ kind: 'festival' | 'event'; n: number }>();
  const out = { festival: 0, event: 0 };
  for (const r of results) out[r.kind] = r.n;
  return out;
}
