// The Countries screen's data: counts, cities, drafts, searches with no results, and the tab / region / search / paging rules.
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  loadCountries,
  pageOfCountries,
  parseCountryQuery,
  type CountryRow,
} from '../../src/lib/admin/countries-table';
import { addListing, makeLive, resetData } from './fixtures';

const q = (s = '') => parseCountryQuery(new URLSearchParams(s));

beforeEach(async () => {
  await resetData();
  await env.DB.prepare('DELETE FROM search_daily').run();
});

describe('reading the countries', () => {
  it('counts published festivals and events, drafts, and cities from addresses', async () => {
    await makeLive('sg');
    await addListing({ id: 'a', kind: 'festival', locality: 'Singapore' });
    await addListing({ id: 'b', kind: 'event', locality: 'Jurong' });
    await addListing({ id: 'c', kind: 'event', locality: 'Jurong' });
    await addListing({ id: 'd', kind: 'event', status: 'draft', locality: 'Hidden Bay' });
    const sg = (await loadCountries(env.DB)).find((c) => c.id === 'sg')!;
    expect(sg).toMatchObject({ live: true, festivals: 1, events: 2, drafts: 1 });
    expect(sg.cities).toBe('Jurong, Singapore');
  });
  it('notes countries with several time zones', async () => {
    const all = await loadCountries(env.DB);
    expect(all.find((c) => c.id === 'au')!.zones).toBe('+11 more zones');
    expect(all.find((c) => c.id === 'my')!.zones).toBe('+1 more zone');
    expect(all.find((c) => c.id === 'sg')!.zones).toBe('');
  });
  it('counts recent searches with no results, for hidden countries only', async () => {
    await makeLive('sg');
    const today = new Date().toISOString().slice(0, 10);
    for (const [value, n] of [
      ['Australia', 4],
      ['australia', 2],
      ['Singapore', 3],
    ] as const) {
      await env.DB.prepare(
        "INSERT INTO search_daily (day, kind, value, n) VALUES (?, 'no_results', ?, ?)",
      )
        .bind(today, value, n)
        .run();
    }
    await env.DB.prepare(
      "INSERT INTO search_daily (day, kind, value, n) VALUES ('2020-01-01', 'no_results', 'Brazil', 9)",
    ).run();
    const all = await loadCountries(env.DB);
    expect(all.find((c) => c.id === 'au')!.searches).toBe(6);
    expect(all.find((c) => c.id === 'sg')!.searches).toBe(0);
    expect(all.find((c) => c.id === 'br')!.searches).toBe(0);
  });
});

describe('what the screen shows', () => {
  const rows = (): CountryRow[] =>
    Array.from({ length: 40 }, (_, i) => ({
      id: `c${i}`,
      slug: `c${i}`,
      name: `Country ${String(i).padStart(2, '0')}`,
      region: i % 2 ? 'East Asia' : 'Caribbean',
      tz: 'Asia/Tokyo',
      zones: '',
      live: i < 3,
      image_key: null,
      festivals: 0,
      events: 0,
      cities: '',
      drafts: 0,
      searches: i === 10 ? 2 : i === 12 ? 7 : 0,
    }));

  it('opens on Live, with counts for every tab', () => {
    const p = pageOfCountries(rows(), q());
    expect(p.total).toBe(3);
    expect(p.tabs).toEqual({ all: 40, live: 3, hidden: 37 });
  });
  it('lists only the regions that have a country in the tab, with counts', () => {
    const p = pageOfCountries(rows(), q('tab=hidden'));
    expect(p.regions).toEqual([
      { name: 'Caribbean', n: 18 },
      { name: 'East Asia', n: 19 },
    ]);
    expect(pageOfCountries(rows(), q('tab=live')).regions.map((r) => r.name)).toEqual([
      'Caribbean',
      'East Asia',
    ]);
  });
  it('pages 15 at a time', () => {
    const first = pageOfCountries(rows(), q('tab=all'));
    expect([first.from, first.to, first.total, first.pages]).toEqual([1, 15, 40, 3]);
    const last = pageOfCountries(rows(), q('tab=all&page=3'));
    expect([last.from, last.to, last.rows.length]).toEqual([31, 40, 10]);
    expect(pageOfCountries(rows(), q('tab=all&page=99')).page).toBe(3);
  });
  it('searches by name, and filters by region', () => {
    expect(pageOfCountries(rows(), q('tab=all&q=country 07')).rows.map((r) => r.id)).toEqual([
      'c7',
    ]);
    expect(pageOfCountries(rows(), q('tab=all&region=Caribbean')).total).toBe(20);
  });
  it('"Searched for" shows only searched countries, most searched first', () => {
    const p = pageOfCountries(rows(), q('tab=hidden&wanted=1'));
    expect(p.rows.map((r) => r.id)).toEqual(['c12', 'c10']);
    expect(p.wantedCount).toBe(2);
  });
  it('treats a bad tab or page as the defaults', () => {
    expect(q('tab=zzz&page=-4')).toMatchObject({ tab: 'live', page: 1 });
  });
});
