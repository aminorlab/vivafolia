import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { listPlaces, listPublicListings } from '../../src/lib/db/listings';
import { nextMonthRange } from '../../src/lib/months';
import { addListing, makeLive, resetData } from './fixtures';

beforeEach(async () => {
  await resetData();
  await makeLive('sg', 'jp');
});

describe('nextMonthRange', () => {
  it('uses the next February, not the one that has passed', () => {
    expect(nextMonthRange(2, '2026-12-07')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
  });
  it('counts the current month while it is running', () => {
    expect(nextMonthRange(12, '2026-12-07')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });
  it('knows a leap February', () => {
    expect(nextMonthRange(2, '2027-06-01')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });
});

describe('listPublicListings', () => {
  it('shows only published listings in live countries', async () => {
    await addListing({ id: 'live-one' });
    await addListing({ id: 'a-draft', status: 'draft' });
    await addListing({ id: 'archived', status: 'archived' });
    await addListing({ id: 'hidden-country', country_id: 'th' });
    const rows = await listPublicListings(env.DB);
    expect(rows.map((r) => r.id)).toEqual(['live-one']);
  });

  it('sorts soonest first and puts dates not announced last', async () => {
    await addListing({ id: 'b-later', start_date: '2027-05-01' });
    await addListing({ id: 'a-tba', date_status: 'tba', start_date: null, typical_month: 3 });
    await addListing({ id: 'c-sooner', start_date: '2027-01-15' });
    const rows = await listPublicListings(env.DB);
    expect(rows.map((r) => r.id)).toEqual(['c-sooner', 'b-later', 'a-tba']);
  });

  it('never exposes private columns', async () => {
    await addListing({
      id: 'claimed',
      claimed_at: '2026-12-02T00:00:00Z',
      claimed_by_email: 'organiser@example.com',
    });
    const [row] = await listPublicListings(env.DB);
    expect(row).toBeDefined();
    for (const key of [
      'claimed_by_email',
      'claimed_at',
      'image_source_note',
      'status',
      'import_id',
    ]) {
      expect(row).not.toHaveProperty(key);
    }
  });

  it('filters by country slug or id', async () => {
    await addListing({ id: 'sg-one' });
    await addListing({ id: 'jp-one', country_id: 'jp', locality: 'Sapporo', venue_name: 'Odori' });
    expect((await listPublicListings(env.DB, { country: 'singapore' })).map((r) => r.id)).toEqual([
      'sg-one',
    ]);
    expect((await listPublicListings(env.DB, { country: 'jp' })).map((r) => r.id)).toEqual([
      'jp-one',
    ]);
    expect(await listPublicListings(env.DB, { country: 'nowhere' })).toEqual([]);
  });

  it('filters by kind and category', async () => {
    await addListing({ id: 'fest', kind: 'festival' });
    await addListing({ id: 'evt', kind: 'event', category_id: 'food' });
    expect((await listPublicListings(env.DB, { kind: 'event' })).map((r) => r.id)).toEqual(['evt']);
    expect((await listPublicListings(env.DB, { category: 'lights' })).map((r) => r.id)).toEqual([
      'fest',
    ]);
  });

  it('filters by month with an overlap test, using the next occurrence', async () => {
    await addListing({ id: 'spans', start_date: '2027-01-20', end_date: '2027-02-05' });
    await addListing({ id: 'inside', start_date: '2027-02-10' });
    await addListing({ id: 'march', start_date: '2027-03-02' });
    await addListing({ id: 'unknown-feb', date_status: 'tba', start_date: null, typical_month: 2 });
    const rows = await listPublicListings(env.DB, { month: 2 }, '2026-12-07');
    expect(rows.map((r) => r.id)).toEqual(['spans', 'inside', 'unknown-feb']);
  });

  it('place: matches a city or region, and adds the same country\u2019s country-wide festivals', async () => {
    await addListing({
      id: 'tokyo-one',
      country_id: 'jp',
      locality: 'Tokyo',
      admin_area: 'Kanto',
      venue_name: 'Ueno',
    });
    await addListing({
      id: 'sapporo-one',
      country_id: 'jp',
      locality: 'Sapporo',
      admin_area: 'Hokkaido',
      venue_name: 'Odori',
    });
    await addListing({
      id: 'japan-wide',
      country_id: 'jp',
      location_scope: 'country',
      venue_name: '',
      locality: '',
    });
    await addListing({
      id: 'sg-wide',
      location_scope: 'country',
      venue_name: '',
      locality: '',
    });
    const city = await listPublicListings(env.DB, { place: 'sapporo' });
    expect(city.map((r) => r.id).sort()).toEqual(['japan-wide', 'sapporo-one']);
    const region = await listPublicListings(env.DB, { place: 'Kanto' });
    expect(region.map((r) => r.id).sort()).toEqual(['japan-wide', 'tokyo-one']);
  });

  it('festival: lists the events during one festival edition', async () => {
    await addListing({ id: 'big-fest-2027', kind: 'festival' });
    await addListing({ id: 'side-event', kind: 'event', festival_id: 'big-fest-2027' });
    await addListing({ id: 'other-event', kind: 'event' });
    const rows = await listPublicListings(env.DB, { festival: 'big-fest-2027' });
    expect(rows.map((r) => r.id)).toEqual(['side-event']);
  });

  it('keeps a cancelled listing only until its original date has passed', async () => {
    await addListing({ id: 'gone', change_status: 'cancelled', start_date: '2020-01-01' });
    await addListing({ id: 'still-there', change_status: 'cancelled', start_date: '2099-01-01' });
    const rows = await listPublicListings(env.DB);
    expect(rows.map((r) => r.id)).toEqual(['still-there']);
  });
});

describe('listPlaces', () => {
  it('lists cities and regions of live countries with something coming up, busiest first then by name', async () => {
    await addListing({
      id: 'p1',
      country_id: 'jp',
      locality: 'Sapporo',
      admin_area: 'Hokkaido',
      venue_name: 'Odori',
    });
    await addListing({
      id: 'p2',
      country_id: 'jp',
      locality: 'Sapporo',
      admin_area: 'Hokkaido',
      venue_name: 'Susukino',
    });
    await addListing({ id: 'p3', country_id: 'th', locality: 'Chiang Mai' });
    const places = await listPlaces(env.DB);
    expect(places.map((p) => `${p.kind}:${p.name}:${p.upcoming}`)).toEqual([
      'region:Hokkaido:2',
      'city:Sapporo:2',
    ]);
    expect(await listPlaces(env.DB, 'singapore')).toEqual([]);
    expect((await listPlaces(env.DB, 'japan')).length).toBe(2);
  });
});
