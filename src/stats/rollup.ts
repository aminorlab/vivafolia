// The nightly rollup (METRICS.md section 2): yesterday's events are read from Analytics Engine, counted with
// SUM(_sample_interval) (never COUNT, because Analytics Engine samples at high volume), and written to four D1
// tables. The report, the admin and the CSV read only those tables. Writing is "set the number", not "add to it",
// so running the same day again leaves the totals exactly as they were.

export interface RollupEnv {
  DB: D1Database;
  /** The Analytics Engine dataset this site writes to ('vivafolia_events' or the staging one). */
  STATS_DATASET?: string;
  CF_ACCOUNT_ID?: string;
  /** A Cloudflare API token with only Account > Account Analytics > Read. */
  CF_STATS_TOKEN?: string;
}

type Row = Record<string, string | number | null>;
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

const DAY_MS = 86_400_000;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** The days to (re)build when the job runs at `now`: yesterday, and the day before in case last night was missed. */
export function daysToRoll(now: Date): string[] {
  return [1, 2].map((n) => isoDay(new Date(now.getTime() - n * DAY_MS))).reverse();
}

const dataset = (name: string) => (/^[a-z0-9_]+$/i.test(name) ? name : 'vivafolia_events');

/** The four questions asked of one UTC day. Every count is SUM(_sample_interval). */
export function buildQueries(day: string, table: string) {
  const from = `${day} 00:00:00`;
  const to = `${isoDay(new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS))} 00:00:00`;
  const when = `timestamp >= toDateTime('${from}') AND timestamp < toDateTime('${to}')`;
  const t = dataset(table);
  return {
    stats: `SELECT blob1 AS metric, blob2 AS listing_id, blob3 AS country, SUM(_sample_interval) AS n
FROM ${t} WHERE ${when} AND blob1 IN ('pageview','impression','click','visitor')
GROUP BY metric, listing_id, country FORMAT JSON`,
    lead: `SELECT blob2 AS listing_id, toUInt32(double1) AS lead_days, SUM(_sample_interval) AS n
FROM ${t} WHERE ${when} AND blob1 = 'pageview' AND blob2 != '' AND double1 >= 0
GROUP BY listing_id, lead_days FORMAT JSON`,
    search: `SELECT blob1 AS kind, blob4 AS value, SUM(_sample_interval) AS n
FROM ${t} WHERE ${when} AND blob1 IN ('tab','month','category','place','no_results') AND blob4 != ''
GROUP BY kind, value FORMAT JSON`,
    source: `SELECT blob1 AS metric, blob6 AS source_group, blob7 AS source, blob8 AS campaign, blob9 AS landing_path, SUM(_sample_interval) AS n
FROM ${t} WHERE ${when} AND blob1 IN ('visit','impression','click')
GROUP BY metric, source_group, source, campaign, landing_path FORMAT JSON`,
  };
}

async function ask(env: RollupEnv, sql: string, fetcher: Fetcher): Promise<Row[]> {
  const res = await fetcher(
    `https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/analytics_engine/sql`,
    { method: 'POST', headers: { Authorization: `Bearer ${env.CF_STATS_TOKEN}` }, body: sql },
  );
  if (!res.ok) throw new Error(`Analytics Engine answered ${res.status}`);
  const body = (await res.json()) as { data?: Row[] };
  if (!Array.isArray(body.data)) throw new Error('Analytics Engine sent no rows');
  return body.data;
}

/** Analytics Engine sends numbers as numbers or text; a sampled count can be fractional, so round to a whole. */
const count = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
const text = (v: unknown) => (typeof v === 'string' ? v : '');

export interface DayRows {
  stats: { listing_id: string; metric: string; country: string; n: number }[];
  lead: { listing_id: string; lead_days: number; n: number }[];
  search: { kind: string; value: string; n: number }[];
  source: {
    group: string;
    source: string;
    campaign: string;
    landing: string;
    visits: number;
    seen: number;
    clicks: number;
  }[];
}

/** Turn Analytics Engine's rows into what the four tables hold. */
export function shapeRows(raw: {
  stats: Row[];
  lead: Row[];
  search: Row[];
  source: Row[];
}): DayRows {
  const stats = raw.stats
    .filter((r) => ['pageview', 'impression', 'click', 'visitor'].includes(text(r.metric)))
    .map((r) => ({
      listing_id: text(r.listing_id),
      metric: text(r.metric),
      country: text(r.country),
      n: count(r.n),
    }));
  const lead = raw.lead
    .map((r) => ({
      listing_id: text(r.listing_id),
      lead_days: Math.round(Number(r.lead_days)),
      n: count(r.n),
    }))
    .filter((r) => r.listing_id && r.lead_days >= 0 && r.lead_days <= 365);
  const search = raw.search
    .map((r) => ({ kind: text(r.kind), value: text(r.value), n: count(r.n) }))
    .filter((r) => r.value);

  // One row per source: visits, listings seen (impressions) and clicks out, from the three kinds of event.
  const merged = new Map<string, DayRows['source'][number]>();
  for (const r of raw.source) {
    const group = text(r.source_group) || 'unknown';
    const landing = text(r.landing_path) || '/';
    const key = JSON.stringify([group, text(r.source), text(r.campaign), landing]);
    const row = merged.get(key) ?? {
      group,
      source: text(r.source),
      campaign: text(r.campaign),
      landing,
      visits: 0,
      seen: 0,
      clicks: 0,
    };
    const n = count(r.n);
    if (r.metric === 'visit') row.visits += n;
    else if (r.metric === 'impression') row.seen += n;
    else if (r.metric === 'click') row.clicks += n;
    merged.set(key, row);
  }
  return { stats, lead, search, source: [...merged.values()] };
}

/** Write one day. Everything lands together or not at all, and a rerun sets the same numbers again. */
export async function writeDay(db: D1Database, day: string, rows: DayRows): Promise<void> {
  const stmts: D1PreparedStatement[] = [];
  for (const r of rows.stats)
    stmts.push(
      db
        .prepare(
          `INSERT INTO stats_daily (day, listing_id, metric, visitor_country, n) VALUES (?,?,?,?,?)
           ON CONFLICT (day, listing_id, metric, visitor_country) DO UPDATE SET n = excluded.n`,
        )
        .bind(day, r.listing_id, r.metric, r.country, r.n),
    );
  for (const r of rows.lead)
    stmts.push(
      db
        .prepare(
          `INSERT INTO lead_daily (day, listing_id, lead_days, n) VALUES (?,?,?,?)
           ON CONFLICT (day, listing_id, lead_days) DO UPDATE SET n = excluded.n`,
        )
        .bind(day, r.listing_id, r.lead_days, r.n),
    );
  for (const r of rows.search)
    stmts.push(
      db
        .prepare(
          `INSERT INTO search_daily (day, kind, value, n) VALUES (?,?,?,?)
           ON CONFLICT (day, kind, value) DO UPDATE SET n = excluded.n`,
        )
        .bind(day, r.kind, r.value, r.n),
    );
  for (const r of rows.source)
    stmts.push(
      db
        .prepare(
          `INSERT INTO source_daily (day, source_group, source, campaign, landing_path, visits, listings_seen, clicks_out)
           VALUES (?,?,?,?,?,?,?,?)
           ON CONFLICT (day, source_group, source, campaign, landing_path)
           DO UPDATE SET visits = excluded.visits, listings_seen = excluded.listings_seen, clicks_out = excluded.clicks_out`,
        )
        .bind(day, r.group, r.source, r.campaign, r.landing, r.visits, r.seen, r.clicks),
    );
  // D1 takes at most 100 statements to a batch.
  for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
}

/** Read one day from Analytics Engine and write it to D1. Throws if any question fails, before writing anything. */
export async function rollDay(
  env: RollupEnv,
  day: string,
  fetcher: Fetcher = fetch,
): Promise<DayRows> {
  const q = buildQueries(day, env.STATS_DATASET ?? 'vivafolia_events');
  const [stats, lead, search, source] = await Promise.all([
    ask(env, q.stats, fetcher),
    ask(env, q.lead, fetcher),
    ask(env, q.search, fetcher),
    ask(env, q.source, fetcher),
  ]);
  const rows = shapeRows({ stats, lead, search, source });
  await writeDay(env.DB, day, rows);
  return rows;
}

/** What the 00:30 Cron Trigger runs. Never throws: a failed night is logged and the next night repeats it. */
export async function runRollup(
  env: RollupEnv,
  now: Date = new Date(),
  fetcher: Fetcher = fetch,
): Promise<{ done: string[]; skipped: string; failed: string[] }> {
  const result = { done: [] as string[], skipped: '', failed: [] as string[] };
  if (!env.CF_ACCOUNT_ID || !env.CF_STATS_TOKEN) {
    result.skipped = 'No CF_ACCOUNT_ID / CF_STATS_TOKEN, so the visit counts were not rolled up.';
    console.log(result.skipped);
    return result;
  }
  for (const day of daysToRoll(now)) {
    try {
      await rollDay(env, day, fetcher);
      result.done.push(day);
    } catch (error) {
      result.failed.push(day);
      console.error(`Stats rollup for ${day} failed:`, error);
    }
  }
  return result;
}
