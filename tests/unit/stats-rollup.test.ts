import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildQueries, daysToRoll, rollDay, runRollup, shapeRows } from '../../src/stats/rollup';

type Row = Record<string, string | number>;

// A stand-in for Analytics Engine: answers each of the four questions by what it asks for.
function fakeEngine(data: { stats?: Row[]; lead?: Row[]; search?: Row[]; source?: Row[] }) {
  const asked: string[] = [];
  const fetcher = async (_url: string, init: RequestInit) => {
    const sql = String(init.body);
    asked.push(sql);
    const rows = sql.includes('double1')
      ? data.lead
      : sql.includes("'visit'")
        ? data.source
        : sql.includes("'no_results'")
          ? data.search
          : data.stats;
    return Response.json({ data: rows ?? [] });
  };
  return { fetcher, asked };
}

const creds = { DB: env.DB, CF_ACCOUNT_ID: 'acct', CF_STATS_TOKEN: 'tok' };
const total = async (table: string, col = 'n') =>
  (await env.DB.prepare(`SELECT COALESCE(SUM(${col}),0) AS t FROM ${table}`).first<{
    t: number;
  }>())!.t;

beforeEach(async () => {
  for (const t of ['stats_daily', 'lead_daily', 'search_daily', 'source_daily'])
    await env.DB.prepare(`DELETE FROM ${t}`).run();
});

describe('the nightly rollup', () => {
  const day = '2026-11-28';
  const engine = {
    stats: [
      { metric: 'pageview', listing_id: 'a', country: 'JP', n: 40 },
      { metric: 'pageview', listing_id: 'a', country: '', n: 5 },
      { metric: 'pageview', listing_id: '', country: 'SG', n: 100 },
      { metric: 'click', listing_id: 'a', country: 'JP', n: '3' },
      { metric: 'visitor', listing_id: '', country: 'SG', n: 60.4 },
    ],
    lead: [
      { listing_id: 'a', lead_days: 12, n: 30 },
      { listing_id: 'a', lead_days: 0, n: 15 },
    ],
    search: [
      { kind: 'tab', value: 'where', n: 9 },
      { kind: 'no_results', value: 'zzqx', n: 6 },
    ],
    source: [
      {
        metric: 'visit',
        source_group: 'search',
        source: 'google',
        campaign: '',
        landing_path: '/',
        n: 50,
      },
      {
        metric: 'impression',
        source_group: 'search',
        source: 'google',
        campaign: '',
        landing_path: '/',
        n: 200,
      },
      {
        metric: 'click',
        source_group: 'search',
        source: 'google',
        campaign: '',
        landing_path: '/',
        n: 10,
      },
      {
        metric: 'visit',
        source_group: 'own',
        source: 'instagram-bio',
        campaign: 'dec',
        landing_path: '',
        n: 7,
      },
    ],
  };

  it('writes the four tables from what Analytics Engine says', async () => {
    await rollDay(creds, day, fakeEngine(engine).fetcher);
    const stats = await env.DB.prepare(
      "SELECT n FROM stats_daily WHERE day = ? AND listing_id = 'a' AND metric = 'pageview' AND visitor_country = 'JP'",
    )
      .bind(day)
      .first<{ n: number }>();
    expect(stats?.n).toBe(40);
    expect(await total('stats_daily')).toBe(40 + 5 + 100 + 3 + 60);
    expect(await total('lead_daily')).toBe(45);
    expect(await total('search_daily')).toBe(15);

    const src = await env.DB.prepare(
      "SELECT visits, listings_seen, clicks_out FROM source_daily WHERE source = 'google'",
    ).first();
    expect(src).toEqual({ visits: 50, listings_seen: 200, clicks_out: 10 });
    const own = await env.DB.prepare(
      "SELECT landing_path, visits FROM source_daily WHERE source = 'instagram-bio'",
    ).first();
    expect(own).toEqual({ landing_path: '/', visits: 7 }); // a blank landing page is the home page
  });

  it('leaves the totals unchanged when the same day is run again', async () => {
    const { fetcher } = fakeEngine(engine);
    await rollDay(creds, day, fetcher);
    const before = [
      await total('stats_daily'),
      await total('lead_daily'),
      await total('search_daily'),
      await total('source_daily', 'visits'),
    ];
    await rollDay(creds, day, fetcher);
    await rollDay(creds, day, fetcher);
    expect([
      await total('stats_daily'),
      await total('lead_daily'),
      await total('search_daily'),
      await total('source_daily', 'visits'),
    ]).toEqual(before);
  });

  it('sets a number again if the answer has moved, rather than adding to it', async () => {
    await rollDay(creds, day, fakeEngine(engine).fetcher);
    const later = {
      ...engine,
      stats: [{ metric: 'pageview', listing_id: 'a', country: 'JP', n: 55 }],
    };
    await rollDay(creds, day, fakeEngine(later).fetcher);
    const row = await env.DB.prepare(
      "SELECT n FROM stats_daily WHERE listing_id = 'a' AND metric = 'pageview' AND visitor_country = 'JP'",
    ).first<{ n: number }>();
    expect(row?.n).toBe(55);
  });

  it('counts with SUM(_sample_interval), never COUNT, for exactly one UTC day', () => {
    for (const sql of Object.values(buildQueries(day, 'vivafolia_events'))) {
      expect(sql).toContain('SUM(_sample_interval)');
      expect(sql).not.toMatch(/COUNT\s*\(/i);
      expect(sql).toContain("toDateTime('2026-11-28 00:00:00')");
      expect(sql).toContain("toDateTime('2026-11-29 00:00:00')");
    }
    expect(buildQueries(day, 'bad; DROP').stats).toContain('FROM vivafolia_events ');
  });

  it('writes nothing when any question fails', async () => {
    const broken = async (_u: string, init: RequestInit) =>
      String(init.body).includes('double1')
        ? new Response('no', { status: 500 })
        : Response.json({ data: engine.stats });
    await expect(rollDay(creds, day, broken)).rejects.toThrow(/500/);
    expect(await total('stats_daily')).toBe(0);
  });

  it('rolls yesterday and the day before, and says so when there is no key', async () => {
    const now = new Date('2026-11-29T00:30:00Z');
    expect(daysToRoll(now)).toEqual(['2026-11-27', '2026-11-28']);

    const none = await runRollup({ DB: env.DB }, now, fakeEngine(engine).fetcher);
    expect(none.skipped).toMatch(/not rolled up/);
    expect(await total('stats_daily')).toBe(0);

    const ok = await runRollup(creds, now, fakeEngine(engine).fetcher);
    expect(ok.done).toEqual(['2026-11-27', '2026-11-28']);
    const days = await env.DB.prepare('SELECT DISTINCT day FROM stats_daily ORDER BY day').all();
    expect(days.results.map((r) => r.day)).toEqual(['2026-11-27', '2026-11-28']);

    const down = await runRollup(creds, now, async () => new Response('x', { status: 503 }));
    expect(down.failed).toHaveLength(2); // logged, never thrown
  });

  it('ignores rows it does not understand', () => {
    const shaped = shapeRows({
      stats: [{ metric: 'bogus', listing_id: 'a', country: 'JP', n: 3 }],
      lead: [{ listing_id: 'a', lead_days: 400, n: 3 }],
      search: [{ kind: 'tab', value: '', n: 3 }],
      source: [],
    });
    expect(shaped).toEqual({ stats: [], lead: [], search: [], source: [] });
  });
});
