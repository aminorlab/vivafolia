// The numbers on the admin Insights screen (ADMIN.md, Admin screens 1a; METRICS.md sections 3.13 and 4).
// Everything is read from the nightly rollup tables, for 30 days, 90 days or 12 months of complete UTC days ending
// yesterday, against the same number of days before. Nothing is estimated: no data shows null, and the page shows "—".
// Blocks that cannot be split by destination (searches, sources) are left out when one destination is chosen.
import {
  leadBuckets,
  medianLead,
  shares,
  MIN_VIEWS,
  MIN_SEEN_FOR_RATE,
} from '../../stats/listing-stats';
import { DAY_MS, eachDay, isoDay, type Period } from '../../stats/period';
import { toCsv } from './csv';
import { changeLabel } from './dashboard';

export const RANGES = { '30': 30, '90': 90, '365': 365 } as const;
export type Range = keyof typeof RANGES;
export const RANGE_LABEL: Record<Range, string> = {
  '30': '30 days',
  '90': '90 days',
  '365': '12 months',
};
export const isRange = (v: unknown): v is Range => typeof v === 'string' && v in RANGES;

/** The last `days` complete days ending yesterday, and the same number before them. */
export function rangePeriods(now: Date, days: number): { current: Period; previous: Period } {
  const today = Date.parse(isoDay(now.getTime()));
  return {
    current: { from: isoDay(today - days * DAY_MS), to: isoDay(today - DAY_MS) },
    previous: { from: isoDay(today - 2 * days * DAY_MS), to: isoDay(today - (days + 1) * DAY_MS) },
  };
}

export interface Tile {
  /** null = no data yet */
  value: number | null;
  change: string | null;
}
export interface Share {
  label: string;
  pct: number;
  /** bar width, widest = 100 */
  width: number;
  note?: string;
}
export interface SourceRow {
  group: string;
  groupLabel: string;
  source: string;
  pct: number;
}
export interface GroupRow {
  group: string;
  label: string;
  /** whole % of visits */
  pct: number;
  clickRate: string | null;
  landsOn: string | null;
}
export interface TopListing {
  id: string;
  name: string;
  kind: 'festival' | 'event';
  views: number;
  clicks: number;
  rate: string | null;
}

export interface Insights {
  range: Range;
  period: Period;
  /** null = all destinations */
  country: { id: string; name: string } | null;
  destinations: { id: string; name: string }[];
  visitors: Tile;
  pageViews: Tile;
  opened: { value: number | null; pctOfViews: number | null };
  clicks: Tile & { oneIn: number | null };
  abroad: number | null;
  daily: { day: string; n: number }[];
  peak: { day: string; n: number } | null;
  /** audience blocks are hidden under 20 listing views */
  enoughViews: boolean;
  from: { label: string; shares: Share[] };
  looking: Share[];
  lead: { buckets: Share[]; median: number | null };
  /** null when a destination is chosen (searches are site-wide) */
  search: {
    words: Share[];
    locate: number | null;
    months: string[];
    categories: string[];
  } | null;
  noResults: { value: string; n: number; status: string }[] | null;
  kinds: {
    festival: { clicks: number; listings: number };
    event: { clicks: number; listings: number };
  };
  sources: { groups: GroupRow[]; top: SourceRow[]; visits: number } | null;
  top: TopListing[];
}

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
const countryName = (code: string) => {
  try {
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
};

const GROUP_LABEL: Record<string, string> = {
  search: 'Search',
  ai: 'AI assistants',
  social: 'Social',
  own: 'Your own links',
  other: 'Other sites',
  unknown: 'Unknown',
};
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function barsOf(items: { label: string; n: number; note?: string }[]): Share[] {
  const pct = shares(items.map((i) => i.n));
  const widest = Math.max(1, ...pct);
  return items.map((it, i) => ({
    label: it.label,
    pct: pct[i]!,
    width: Math.round((pct[i]! / widest) * 100),
    ...(it.note ? { note: it.note } : {}),
  }));
}

/** Top rows, then the rest as one "Other · N countries" row. */
function foldCountries(rows: { code: string; n: number }[], keep: number): Share[] {
  const sorted = rows
    .filter((r) => r.n > 0)
    .sort((a, b) => b.n - a.n || a.code.localeCompare(b.code));
  const head = sorted.slice(0, keep).map((r) => ({ label: countryName(r.code), n: r.n }));
  const rest = sorted.slice(keep);
  if (rest.length) {
    head.push({
      label: `Other · ${rest.length} ${rest.length === 1 ? 'country' : 'countries'}`,
      n: rest.reduce((a, r) => a + r.n, 0),
    });
  }
  return barsOf(head);
}

function landsOn(path: string, slugs: Set<string>): string {
  if (path === '/' || path === '') return 'Home';
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 1) return slugs.has(parts[0]!) ? 'Country page' : 'Other page';
  return slugs.has(parts[0]!) ? 'Listing page' : 'Other page';
}

export async function loadInsights(
  db: D1Database,
  now: Date,
  range: Range,
  countryId: string | null,
): Promise<Insights> {
  const { current: p, previous: before } = rangePeriods(now, RANGES[range]);

  const countries = (
    await db
      .prepare('SELECT id, slug, name FROM countries ORDER BY name')
      .all<{ id: string; slug: string; name: string }>()
  ).results;
  const chosen = countryId ? (countries.find((c) => c.id === countryId) ?? null) : null;
  const slugs = new Set(countries.map((c) => c.slug));
  const destinations = (
    await db
      .prepare(
        `SELECT DISTINCT c.id, c.name FROM countries c JOIN listings l ON l.country_id = c.id
         WHERE l.status = 'published' ORDER BY c.name`,
      )
      .all<{ id: string; name: string }>()
  ).results;

  // Rows of stats_daily limited to one destination's listings, when one is chosen.
  const scope = chosen ? ' AND s.listing_id IN (SELECT id FROM listings WHERE country_id = ?)' : '';
  const scopeBind = chosen ? [chosen.id] : [];

  async function sum(metric: string, per: Period, listingsOnly = false): Promise<number | null> {
    const row = await db
      .prepare(
        `SELECT COUNT(*) AS rows, COALESCE(SUM(n), 0) AS total FROM stats_daily s
         WHERE metric = ? AND day BETWEEN ? AND ?${listingsOnly ? " AND listing_id <> ''" : ''}${scope}`,
      )
      .bind(metric, per.from, per.to, ...scopeBind)
      .first<{ rows: number; total: number }>();
    return row && row.rows > 0 ? row.total : null;
  }
  const tile = (value: number | null, earlier: number | null): Tile => ({
    value,
    change: value !== null && earlier !== null ? changeLabel(value, earlier) : null,
  });

  const [visitors, visitorsB, views, viewsB, opened, clicks, clicksB] = await Promise.all([
    sum('visitor', p),
    sum('visitor', before),
    sum('pageview', p),
    sum('pageview', before),
    sum('pageview', p, true),
    sum('click', p, true),
    sum('click', before, true),
  ]);

  // Page views per day
  const dayRows = (
    await db
      .prepare(
        `SELECT day, SUM(n) AS n FROM stats_daily s WHERE metric = 'pageview' AND day BETWEEN ? AND ?${scope} GROUP BY day`,
      )
      .bind(p.from, p.to, ...scopeBind)
      .all<{ day: string; n: number }>()
  ).results;
  const byDay = new Map(dayRows.map((r) => [r.day, r.n]));
  const daily = eachDay(p).map((day) => ({ day, n: byDay.get(day) ?? 0 }));
  const peakDay = daily.reduce<{ day: string; n: number } | null>(
    (best, d) => (d.n > 0 && (!best || d.n > best.n) ? d : best),
    null,
  );

  // From abroad, and where they're looking: listing page views only.
  const origin = (
    await db
      .prepare(
        `SELECT s.visitor_country AS code, UPPER(l.country_id) AS home, SUM(s.n) AS n
         FROM stats_daily s JOIN listings l ON l.id = s.listing_id
         WHERE s.metric = 'pageview' AND s.day BETWEEN ? AND ?${scope}
         GROUP BY s.visitor_country, l.country_id`,
      )
      .bind(p.from, p.to, ...scopeBind)
      .all<{ code: string; home: string; n: number }>()
  ).results;
  const known = origin.filter((r) => r.code !== '');
  const knownTotal = known.reduce((a, r) => a + r.n, 0);
  const abroadN = known.filter((r) => r.code !== r.home).reduce((a, r) => a + r.n, 0);
  const enoughViews = (opened ?? 0) >= MIN_VIEWS;

  // Where travellers come from: unique visitors by country; with a destination, its listing views.
  let fromRows: { code: string; n: number }[];
  if (chosen) {
    const m = new Map<string, number>();
    for (const r of known) m.set(r.code, (m.get(r.code) ?? 0) + r.n);
    fromRows = [...m].map(([code, n]) => ({ code, n }));
  } else {
    fromRows = (
      await db
        .prepare(
          `SELECT visitor_country AS code, SUM(n) AS n FROM stats_daily
           WHERE metric = 'visitor' AND visitor_country <> '' AND day BETWEEN ? AND ? GROUP BY visitor_country`,
        )
        .bind(p.from, p.to)
        .all<{ code: string; n: number }>()
    ).results;
  }

  const lookingRows = (
    await db
      .prepare(
        `SELECT c.name AS label, SUM(s.n) AS n FROM stats_daily s
         JOIN listings l ON l.id = s.listing_id JOIN countries c ON c.id = l.country_id
         WHERE s.metric = 'pageview' AND s.day BETWEEN ? AND ?${scope} GROUP BY c.id ORDER BY n DESC, c.name LIMIT 6`,
      )
      .bind(p.from, p.to, ...scopeBind)
      .all<{ label: string; n: number }>()
  ).results;

  // Lead time
  const leads = (
    await db
      .prepare(
        `SELECT lead_days, SUM(n) AS n FROM lead_daily
         WHERE day BETWEEN ? AND ?${chosen ? ' AND listing_id IN (SELECT id FROM listings WHERE country_id = ?)' : ''}
         GROUP BY lead_days`,
      )
      .bind(p.from, p.to, ...scopeBind)
      .all<{ lead_days: number; n: number }>()
  ).results;

  // Searches (whole site only)
  let search: Insights['search'] = null;
  let noResults: Insights['noResults'] = null;

  if (!chosen) {
    const sd = (
      await db
        .prepare(
          `SELECT kind, value, SUM(n) AS n FROM search_daily WHERE day BETWEEN ? AND ? GROUP BY kind, value`,
        )
        .bind(p.from, p.to)
        .all<{ kind: string; value: string; n: number }>()
    ).results;
    const visits =
      (
        await db
          .prepare(
            'SELECT COALESCE(SUM(visits), 0) AS n FROM source_daily WHERE day BETWEEN ? AND ?',
          )
          .bind(p.from, p.to)
          .first<{ n: number }>()
      )?.n ?? 0;
    const tab = (v: string) => sd.find((r) => r.kind === 'tab' && r.value === v)?.n ?? 0;
    const words = [
      { label: 'When · months', n: tab('when') },
      { label: 'Where · places', n: tab('where') },
      { label: 'What · categories', n: tab('what') },
    ];
    const top = (kind: string, name: (v: string) => string) =>
      sd
        .filter((r) => r.kind === kind && r.n > 0)
        .sort((a, b) => b.n - a.n || a.value.localeCompare(b.value))
        .slice(0, 3)
        .map((r) => name(r.value));
    const used = words.reduce((a, w) => a + w.n, 0);
    search = {
      words: used > 0 ? barsOf(words) : [],
      locate: visits > 0 && tab('locate') > 0 ? Math.round((tab('locate') / visits) * 100) : null,
      months: top('month', (v) => MONTHS[Number(v) - 1] ?? v),
      categories: top('category', (v) => v),
    };

    const nr = sd
      .filter((r) => r.kind === 'no_results' && r.n >= 5)
      .sort((a, b) => b.n - a.n || a.value.localeCompare(b.value));
    noResults = [];
    for (const r of nr.slice(0, 8)) {
      const match = countries.find((c) => c.name.toLowerCase() === r.value);
      let status = '';
      if (match) {
        const drafts = await db
          .prepare("SELECT COUNT(*) AS n FROM listings WHERE country_id = ? AND status = 'draft'")
          .bind(match.id)
          .first<{ n: number }>();
        status =
          drafts && drafts.n > 0
            ? `${drafts.n} draft${drafts.n === 1 ? '' : 's'}`
            : 'not covered yet';
      }
      noResults.push({ value: r.value, n: r.n, status });
    }
  }

  // Festivals vs events
  const kindRows = (
    await db
      .prepare(
        `SELECT l.kind AS kind, COUNT(DISTINCT l.id) AS listings,
                COALESCE(SUM(CASE WHEN s.metric = 'click' AND s.day BETWEEN ? AND ? THEN s.n END), 0) AS clicks
         FROM listings l LEFT JOIN stats_daily s ON s.listing_id = l.id
         WHERE l.status = 'published' AND (l.published_at IS NULL OR substr(l.published_at, 1, 10) <= ?)
           ${chosen ? 'AND l.country_id = ?' : ''}
         GROUP BY l.kind`,
      )
      .bind(p.from, p.to, p.to, ...scopeBind)
      .all<{ kind: string; listings: number; clicks: number }>()
  ).results;
  const kindOf = (k: string) => {
    const r = kindRows.find((x) => x.kind === k);
    return { clicks: r?.clicks ?? 0, listings: r?.listings ?? 0 };
  };

  // Sources (whole site only)
  let sources: Insights['sources'] = null;
  if (!chosen) {
    const sg = (
      await db
        .prepare(
          `SELECT source_group AS g, SUM(visits) AS visits, SUM(listings_seen) AS seen, SUM(clicks_out) AS clicks
           FROM source_daily WHERE day BETWEEN ? AND ? GROUP BY source_group`,
        )
        .bind(p.from, p.to)
        .all<{ g: string; visits: number; seen: number; clicks: number }>()
    ).results;
    if (sg.length > 0) {
      const paths = (
        await db
          .prepare(
            `SELECT source_group AS g, landing_path AS path, SUM(visits) AS n FROM source_daily
             WHERE day BETWEEN ? AND ? GROUP BY source_group, landing_path`,
          )
          .bind(p.from, p.to)
          .all<{ g: string; path: string; n: number }>()
      ).results;
      const order = Object.keys(GROUP_LABEL);
      const ordered = [...sg].sort(
        (a, b) => b.visits - a.visits || order.indexOf(a.g) - order.indexOf(b.g),
      );
      const pct = shares(ordered.map((r) => r.visits));
      const groups: GroupRow[] = ordered.map((r, i) => {
        const types = new Map<string, number>();
        for (const x of paths.filter((x) => x.g === r.g)) {
          const t = landsOn(x.path, slugs);
          types.set(t, (types.get(t) ?? 0) + x.n);
        }
        const best = [...types].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
        return {
          group: r.g,
          label: GROUP_LABEL[r.g] ?? r.g,
          pct: pct[i]!,
          clickRate:
            r.seen >= MIN_SEEN_FOR_RATE ? `${((r.clicks / r.seen) * 100).toFixed(1)}%` : null,
          landsOn: best ? best[0] : null,
        };
      });
      const sr = (
        await db
          .prepare(
            `SELECT source_group AS g, source, SUM(visits) AS n FROM source_daily
             WHERE day BETWEEN ? AND ? GROUP BY source_group, source ORDER BY n DESC, source LIMIT 8`,
          )
          .bind(p.from, p.to)
          .all<{ g: string; source: string; n: number }>()
      ).results;
      const total = sg.reduce((a, r) => a + r.visits, 0);
      const top: SourceRow[] = sr
        .filter((r) => r.n / total >= 0.01)
        .map((r) => ({
          group: r.g,
          groupLabel: GROUP_LABEL[r.g] ?? r.g,
          source: r.source || '(no referrer)',
          pct: Math.round((r.n / total) * 100),
        }));
      sources = { groups, top, visits: total };
    }
  }

  // Top listings
  const topRows = (
    await db
      .prepare(
        `SELECT l.id, l.name, l.kind,
                SUM(CASE WHEN s.metric = 'pageview' THEN s.n ELSE 0 END) AS views,
                SUM(CASE WHEN s.metric = 'click' THEN s.n ELSE 0 END) AS clicks,
                SUM(CASE WHEN s.metric = 'impression' THEN s.n ELSE 0 END) AS seen
         FROM stats_daily s JOIN listings l ON l.id = s.listing_id
         WHERE s.day BETWEEN ? AND ?${scope}
         GROUP BY l.id HAVING views > 0 ORDER BY views DESC, l.name LIMIT 10`,
      )
      .bind(p.from, p.to, ...scopeBind)
      .all<{
        id: string;
        name: string;
        kind: 'festival' | 'event';
        views: number;
        clicks: number;
        seen: number;
      }>()
  ).results;

  return {
    range,
    period: p,
    country: chosen ? { id: chosen.id, name: chosen.name } : null,
    destinations,
    visitors: tile(visitors, visitorsB),
    pageViews: tile(views, viewsB),
    opened: {
      value: opened,
      pctOfViews: opened !== null && views ? Math.round((opened / views) * 100) : null,
    },
    clicks: {
      ...tile(clicks, clicksB),
      oneIn: clicks && visitors ? Math.max(1, Math.round(visitors / clicks)) : null,
    },
    abroad: enoughViews && knownTotal > 0 ? Math.round((abroadN / knownTotal) * 100) : null,
    daily,
    peak: peakDay,
    enoughViews,
    from: {
      label: chosen ? 'listing views' : 'visitors',
      shares: enoughViews ? foldCountries(fromRows, 5) : [],
    },
    looking: enoughViews ? barsOf(lookingRows.map((r) => ({ label: r.label, n: r.n }))) : [],
    lead: {
      buckets: enoughViews
        ? leadBuckets(leads).map((b) => ({ label: b.label, pct: b.pct, width: b.width }))
        : [],
      median: enoughViews ? medianLead(leads) : null,
    },
    search,
    noResults,
    kinds: { festival: kindOf('festival'), event: kindOf('event') },
    sources,
    top: topRows.map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind,
      views: r.views,
      clicks: r.clicks,
      rate: r.seen >= MIN_SEEN_FOR_RATE ? `${((r.clicks / r.seen) * 100).toFixed(1)}%` : null,
    })),
  };
}

/** The same numbers as a spreadsheet: one row per number, so it opens cleanly in Excel or Sheets. */
export function insightsCsv(d: Insights): string {
  const where = d.country ? d.country.name : 'All destinations';
  const num = (v: number | null) => (v === null ? '' : String(v));
  const rows: string[][] = [
    ['Section', 'Item', 'Value', 'Change vs previous period', 'Note'],
    ['Period', `${d.period.from} to ${d.period.to}`, RANGE_LABEL[d.range], '', where],
    [
      'Totals',
      'Visitors',
      num(d.visitors.value),
      d.visitors.change ?? '',
      'Unique per day, added up',
    ],
    ['Totals', 'Page views', num(d.pageViews.value), d.pageViews.change ?? '', ''],
    ['Totals', 'Listings opened', num(d.opened.value), '', ''],
    ['Totals', 'Clicks to official sites', num(d.clicks.value), d.clicks.change ?? '', ''],
    ['Totals', 'From abroad (% of listing views)', num(d.abroad), '', ''],
  ];
  for (const x of d.daily) rows.push(['Page views per day', x.day, String(x.n), '', '']);
  for (const x of d.from.shares)
    rows.push([
      `Where travellers come from (% of ${d.from.label})`,
      x.label,
      String(x.pct),
      '',
      '',
    ]);
  for (const x of d.looking)
    rows.push(["Where they're looking (% of listing views)", x.label, String(x.pct), '', '']);
  for (const x of d.lead.buckets)
    rows.push(['How far ahead they plan (% of listing views)', x.label, String(x.pct), '', '']);
  if (d.lead.median !== null)
    rows.push(['How far ahead they plan', 'Median days', String(d.lead.median), '', '']);
  if (d.search) {
    for (const x of d.search.words)
      rows.push(['How they use the search (% of searches)', x.label, String(x.pct), '', '']);
    if (d.search.locate !== null)
      rows.push([
        'How they use the search',
        'Use my location (% of visits)',
        String(d.search.locate),
        '',
        '',
      ]);
  }
  for (const x of d.noResults ?? [])
    rows.push(['Searches with no results', x.value, String(x.n), '', x.status]);
  rows.push([
    'Festivals and events',
    'Festival clicks',
    String(d.kinds.festival.clicks),
    '',
    `${d.kinds.festival.listings} listings`,
  ]);
  rows.push([
    'Festivals and events',
    'Event clicks',
    String(d.kinds.event.clicks),
    '',
    `${d.kinds.event.listings} listings`,
  ]);
  for (const x of d.sources?.groups ?? [])
    rows.push([
      'How people found Vivafolia (% of visits)',
      x.label,
      String(x.pct),
      x.clickRate ?? '',
      x.landsOn ?? '',
    ]);
  for (const x of d.top)
    rows.push(['Top listings', x.name, String(x.views), '', `${x.clicks} clicks out`]);
  return '﻿' + toCsv(rows);
}
