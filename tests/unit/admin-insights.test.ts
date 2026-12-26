import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { insightsCsv, loadInsights, rangePeriods } from '../../src/lib/admin/insights';
import { addListing, resetData } from './fixtures';

// 29 Nov 2026: the 30 days are 30 Oct to 28 Nov, and the 30 before end on 29 Oct.
const NOW = new Date('2026-11-29T10:00:00Z');

async function stat(day: string, metric: string, n: number, listing = '', country = '') {
  await env.DB.prepare(
    'INSERT INTO stats_daily (day, listing_id, metric, visitor_country, n) VALUES (?,?,?,?,?)',
  )
    .bind(day, listing, metric, country, n)
    .run();
}
const search = (kind: string, value: string, n: number) =>
  env.DB.prepare('INSERT INTO search_daily (day, kind, value, n) VALUES (?,?,?,?)')
    .bind('2026-11-20', kind, value, n)
    .run();
const source = (g: string, s: string, path: string, visits: number, seen: number, clicks: number) =>
  env.DB.prepare(
    'INSERT INTO source_daily (day, source_group, source, landing_path, visits, listings_seen, clicks_out) VALUES (?,?,?,?,?,?,?)',
  )
    .bind('2026-11-20', g, s, path, visits, seen, clicks)
    .run();

// A seeded month. Every number asserted below can be added up by hand from these rows.
async function seed() {
  await addListing({ id: 'a', name: 'Alpha', country_id: 'sg', kind: 'festival' });
  await addListing({ id: 'b', name: 'Beta', country_id: 'jp', kind: 'event' });
  await addListing({ id: 'c', name: 'Gamma', country_id: 'sg', kind: 'event' });
  await stat('2026-11-28', 'visitor', 60, '', 'JP');
  await stat('2026-11-27', 'visitor', 40, '', 'SG');
  await stat('2026-10-29', 'visitor', 50, '', 'SG'); // the 30 before
  await stat('2026-11-28', 'pageview', 30, '', 'SG'); // not a listing
  await stat('2026-11-28', 'pageview', 40, 'a', 'JP');
  await stat('2026-11-28', 'pageview', 20, 'a', 'SG');
  await stat('2026-11-27', 'pageview', 10, 'b', 'JP');
  await stat('2026-10-29', 'pageview', 50, 'a', 'SG'); // the 30 before
  await stat('2026-11-29', 'pageview', 999, 'a', 'SG'); // today: never counted
  await stat('2026-11-28', 'click', 7, 'a');
  await stat('2026-11-28', 'click', 3, 'b');
  await stat('2026-11-28', 'click', 2, 'c');
  await env.DB.prepare('INSERT INTO lead_daily (day, listing_id, lead_days, n) VALUES (?,?,?,?)')
    .bind('2026-11-28', 'a', 10, 30)
    .run();
  await env.DB.prepare('INSERT INTO lead_daily (day, listing_id, lead_days, n) VALUES (?,?,?,?)')
    .bind('2026-11-28', 'a', 100, 10)
    .run();
  await search('tab', 'when', 6);
  await search('tab', 'where', 3);
  await search('tab', 'what', 1);
  await search('tab', 'locate', 10);
  await search('month', '12', 5);
  await search('no_results', 'laos', 7);
  await search('no_results', 'peru', 4); // under 5: not shown
  await source('search', 'google', '/', 60, 200, 10);
  await source('unknown', '', '/singapore/a', 40, 50, 2);
}

beforeEach(async () => {
  await resetData();
  for (const t of ['stats_daily', 'lead_daily', 'search_daily', 'source_daily'])
    await env.DB.prepare(`DELETE FROM ${t}`).run();
});

describe('Insights ranges', () => {
  it('uses complete days ending yesterday, and the same number before', () => {
    expect(rangePeriods(NOW, 30)).toEqual({
      current: { from: '2026-10-30', to: '2026-11-28' },
      previous: { from: '2026-09-30', to: '2026-10-29' },
    });
    expect(rangePeriods(NOW, 90).current).toEqual({ from: '2026-08-31', to: '2026-11-28' });
    expect(rangePeriods(NOW, 365).current.to).toBe('2026-11-28');
  });
});

describe('Insights numbers match the rollup tables for a seeded month', () => {
  it('shows nothing counted yet when the rollup is empty', async () => {
    const d = await loadInsights(env.DB, NOW, '30', null);
    expect(d.visitors.value).toBeNull();
    expect(d.pageViews.value).toBeNull();
    expect(d.abroad).toBeNull();
    expect(d.peak).toBeNull();
    expect(d.sources).toBeNull();
    expect(d.top).toEqual([]);
  });

  it('adds up the five tiles', async () => {
    await seed();
    const d = await loadInsights(env.DB, NOW, '30', null);
    expect(d.visitors).toEqual({ value: 100, change: '+100%' });
    expect(d.pageViews).toEqual({ value: 100, change: '+100%' }); // 30 + 40 + 20 + 10; today left out
    expect(d.opened).toEqual({ value: 70, pctOfViews: 70 });
    expect(d.clicks.value).toBe(12);
    expect(d.clicks.oneIn).toBe(8); // 100 visitors / 12 clicks
    expect(d.abroad).toBe(57); // 40 of 70 listing views came from outside the listing's country
    expect(d.peak).toEqual({ day: '2026-11-28', n: 90 });
    expect(d.daily).toHaveLength(30);
  });

  it('shares add to 100 for countries, destinations and lead times', async () => {
    await seed();
    const d = await loadInsights(env.DB, NOW, '30', null);
    expect(d.from.shares.map((s) => [s.label, s.pct])).toEqual([
      ['Japan', 60],
      ['Singapore', 40],
    ]);
    expect(d.looking.map((s) => [s.label, s.pct])).toEqual([
      ['Singapore', 86],
      ['Japan', 14],
    ]);
    expect(d.lead.median).toBe(10);
    expect(d.lead.buckets.reduce((a, b) => a + b.pct, 0)).toBe(100);
  });

  it('reads searches, no-results, festivals vs events, sources and top listings', async () => {
    await seed();
    const d = await loadInsights(env.DB, NOW, '30', null);
    expect(d.search?.words.map((w) => w.pct)).toEqual([60, 30, 10]);
    expect(d.search?.locate).toBe(10); // 10 taps over 100 visits
    expect(d.search?.months).toEqual(['December']);
    expect(d.noResults).toEqual([{ value: 'laos', n: 7, status: 'not covered yet' }]);
    expect(d.kinds.festival).toEqual({ clicks: 7, listings: 1 });
    expect(d.kinds.event).toEqual({ clicks: 5, listings: 2 });
    expect(d.sources?.groups.map((g) => [g.group, g.pct, g.clickRate, g.landsOn])).toEqual([
      ['search', 60, '5.0%', 'Home'],
      ['unknown', 40, null, 'Listing page'], // 50 listings seen is under 100
    ]);
    expect(d.top.map((t) => [t.id, t.views, t.clicks])).toEqual([
      ['a', 60, 7],
      ['b', 10, 3],
    ]);
  });

  it('can be limited to one destination', async () => {
    await seed();
    const d = await loadInsights(env.DB, NOW, '30', 'jp');
    expect(d.country?.name).toBe('Japan');
    expect(d.pageViews.value).toBe(10);
    expect(d.visitors.value).toBeNull(); // visitors aren't split by destination
    expect(d.clicks.value).toBe(3);
    expect(d.search).toBeNull();
    expect(d.sources).toBeNull();
    expect(d.top.map((t) => t.id)).toEqual(['b']);
  });

  it('hides the audience blocks under 20 listing views', async () => {
    await addListing({ id: 'a' });
    await stat('2026-11-28', 'pageview', 19, 'a', 'JP');
    const d = await loadInsights(env.DB, NOW, '30', null);
    expect(d.enoughViews).toBe(false);
    expect(d.abroad).toBeNull();
    expect(d.looking).toEqual([]);
    expect(d.from.shares).toEqual([]);
  });

  it('writes the same numbers to the CSV', async () => {
    await seed();
    const csv = insightsCsv(await loadInsights(env.DB, NOW, '30', null));
    expect(csv).toContain('Totals,Visitors,100,+100%');
    expect(csv).toContain('Totals,Clicks to official sites,12');
    expect(csv).toContain('Searches with no results,laos,7');
    expect(csv.startsWith('\uFEFFSection,')).toBe(true);
  });
});
