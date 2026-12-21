// The Countries screen (ADMIN.md §6, prototype/admin/countries.html): every country, live or hidden, with what is
// listed in it. 246 rows, so everything is read once and filtered here; the page only ever shows 15 of them.

export const COUNTRY_PAGE_SIZE = 15;
export const TABS = ['all', 'live', 'hidden'] as const;
export type Tab = (typeof TABS)[number];

/** Countries with several time zones, and how many (from the header of migrations/0002_countries.sql). */
const ZONES: Record<string, number> = {
  aq: 10,
  ar: 12,
  au: 12,
  br: 16,
  ca: 23,
  cl: 4,
  cn: 2,
  cy: 2,
  cd: 2,
  ec: 2,
  pf: 3,
  de: 2,
  gl: 4,
  id: 4,
  kz: 7,
  ki: 3,
  my: 2,
  mh: 2,
  mx: 12,
  fm: 3,
  mn: 2,
  nz: 2,
  ps: 2,
  pg: 2,
  pt: 3,
  ru: 26,
  es: 3,
  ua: 2,
  us: 29,
  um: 2,
  uz: 2,
};

export interface CountryQuery {
  tab: Tab;
  region: string;
  q: string;
  wanted: boolean;
  page: number;
}

export function parseCountryQuery(params: URLSearchParams): CountryQuery {
  const tab = params.get('tab');
  const page = Number(params.get('page'));
  return {
    tab: (TABS as readonly string[]).includes(tab ?? '') ? (tab as Tab) : 'live',
    region: (params.get('region') ?? '').slice(0, 60),
    q: (params.get('q') ?? '').trim().slice(0, 100),
    wanted: params.get('wanted') === '1',
    page: Number.isInteger(page) && page > 0 ? Math.min(page, 100_000) : 1,
  };
}

export interface CountryRow {
  id: string;
  slug: string;
  name: string;
  region: string;
  tz: string;
  /** '+9 more zones', or '' for a country with one. */
  zones: string;
  live: boolean;
  image_key: string | null;
  festivals: number;
  events: number;
  /** Cities from published listings' addresses, as 'Sapporo, Otaru'. */
  cities: string;
  drafts: number;
  /** Searches with no results in the last 30 days that were for this country. */
  searches: number;
}

interface Raw {
  id: string;
  slug: string;
  name: string;
  region: string;
  tz: string;
  is_live: number;
  image_key: string | null;
}

export async function loadCountries(db: D1Database): Promise<CountryRow[]> {
  const [countries, counts, places, searches] = await Promise.all([
    db
      .prepare('SELECT id, slug, name, region, tz, is_live, image_key FROM countries ORDER BY name')
      .all<Raw>(),
    db
      .prepare(
        `SELECT country_id AS id,
                SUM(CASE WHEN status = 'published' AND kind = 'festival' THEN 1 ELSE 0 END) AS festivals,
                SUM(CASE WHEN status = 'published' AND kind = 'event' THEN 1 ELSE 0 END) AS events,
                SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END) AS drafts
         FROM listings GROUP BY country_id`,
      )
      .all<{ id: string; festivals: number; events: number; drafts: number }>(),
    db
      .prepare(
        `SELECT country_id AS id, locality, COUNT(*) AS n FROM listings
         WHERE status = 'published' AND location_scope <> 'country' AND locality <> ''
         GROUP BY country_id, locality ORDER BY n DESC, locality`,
      )
      .all<{ id: string; locality: string }>(),
    db
      .prepare(
        `SELECT lower(value) AS term, SUM(n) AS n FROM search_daily
         WHERE kind = 'no_results' AND day >= date('now', '-30 days') GROUP BY lower(value)`,
      )
      .all<{ term: string; n: number }>(),
  ]);
  const byId = new Map(counts.results.map((c) => [c.id, c]));
  const cityList = new Map<string, string[]>();
  for (const p of places.results) {
    const list = cityList.get(p.id) ?? [];
    list.push(p.locality);
    cityList.set(p.id, list);
  }
  const wanted = new Map(searches.results.map((s) => [s.term, s.n]));
  return countries.results.map((c) => {
    const n = byId.get(c.id);
    const cities = cityList.get(c.id) ?? [];
    const zones = ZONES[c.id] ? ZONES[c.id] - 1 : 0;
    return {
      id: c.id,
      slug: c.slug,
      name: c.name,
      region: c.region,
      tz: c.tz,
      zones: zones ? `+${zones} more zone${zones === 1 ? '' : 's'}` : '',
      live: c.is_live === 1,
      image_key: c.image_key,
      festivals: n?.festivals ?? 0,
      events: n?.events ?? 0,
      cities:
        cities.length > 3
          ? `${cities.slice(0, 3).join(', ')} +${cities.length - 3}`
          : cities.join(', '),
      drafts: n?.drafts ?? 0,
      searches: c.is_live === 1 ? 0 : (wanted.get(c.name.toLowerCase()) ?? 0),
    };
  });
}

export interface CountryPage {
  rows: CountryRow[];
  tabs: Record<Tab, number>;
  /** Regions that have a country in the current tab, with how many. */
  regions: { name: string; n: number }[];
  wantedCount: number;
  total: number;
  page: number;
  pages: number;
  from: number;
  to: number;
}

/** Applies the tab, region, search box, "Searched for" and paging to the full list. */
export function pageOfCountries(all: CountryRow[], q: CountryQuery): CountryPage {
  const inTab = (c: CountryRow) => q.tab === 'all' || (q.tab === 'live' ? c.live : !c.live);
  const tabs = {
    all: all.length,
    live: all.filter((c) => c.live).length,
    hidden: all.filter((c) => !c.live).length,
  };
  const tabbed = all.filter(inTab);
  const counts = new Map<string, number>();
  for (const c of tabbed) counts.set(c.region, (counts.get(c.region) ?? 0) + 1);
  const regions = [...counts]
    .map(([name, n]) => ({ name, n }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const needle = q.q.toLowerCase();
  const inRegion = tabbed.filter(
    (c) =>
      (!q.region || c.region === q.region) &&
      (!needle || c.name.toLowerCase().includes(needle) || c.id === needle),
  );
  const wantedCount = inRegion.filter((c) => c.searches > 0).length;
  const list = q.wanted
    ? inRegion.filter((c) => c.searches > 0).sort((a, b) => b.searches - a.searches)
    : inRegion;
  const pages = Math.max(1, Math.ceil(list.length / COUNTRY_PAGE_SIZE));
  const page = Math.min(q.page, pages);
  const start = (page - 1) * COUNTRY_PAGE_SIZE;
  return {
    rows: list.slice(start, start + COUNTRY_PAGE_SIZE),
    tabs,
    regions,
    wantedCount,
    total: list.length,
    page,
    pages,
    from: list.length ? start + 1 : 0,
    to: Math.min(list.length, start + COUNTRY_PAGE_SIZE),
  };
}
