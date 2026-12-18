import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  PAGE_SIZE,
  countriesWithListings,
  parseTableQuery,
  queryListings,
  statusCounts,
  type TableQuery,
} from '../../src/lib/admin/listings-table';
import { addListing, resetData } from './fixtures';

const any: TableQuery = { q: '', country: '', status: '', kind: '', month: 0, page: 1 };
const q = (over: Partial<TableQuery> = {}): TableQuery => ({ ...any, ...over });

describe('parseTableQuery', () => {
  it('reads valid filters', () => {
    const p = new URLSearchParams('q= lantern &country=SG&status=draft&kind=event&month=2&page=3');
    expect(parseTableQuery(p)).toEqual({
      q: 'lantern',
      country: 'sg',
      status: 'draft',
      kind: 'event',
      month: 2,
      page: 3,
    });
  });

  it('ignores anything unrecognised instead of failing', () => {
    const p = new URLSearchParams('country=sgp&status=gone&kind=x&month=13&page=-2');
    expect(parseTableQuery(p)).toEqual(any);
  });

  it('lets the screen force a kind', () => {
    expect(parseTableQuery(new URLSearchParams('kind=event'), 'festival').kind).toBe('festival');
  });
});

describe('queryListings', () => {
  beforeEach(async () => {
    await resetData();
    await addListing({ id: 'pub-fest', name: 'Lantern Fest', status: 'published' });
    await addListing({
      id: 'draft-event',
      name: 'Untitled draft',
      kind: 'event',
      status: 'draft',
      one_line: '',
      type_label: '',
      category_id: null,
      cost_text: '',
      official_url: '',
      start_date: null,
      date_status: 'tba',
      typical_month: 3,
      venue_name: '',
      locality: '',
    });
    await addListing({
      id: 'old-jp',
      name: 'Old Matsuri',
      country_id: 'jp',
      locality: 'Kyoto',
      status: 'archived',
      start_date: '2026-07-10',
    });
  });

  it('shows every status in every country, hidden ones too, drafts first', async () => {
    const page = await queryListings(env.DB, q());
    expect(page.total).toBe(3);
    expect(page.rows.map((r) => r.id)).toEqual(['draft-event', 'pub-fest', 'old-jp']);
    expect(page.rows[2]?.country_live).toBe(0);
  });

  it('filters by status, kind, country and month', async () => {
    expect((await queryListings(env.DB, q({ status: 'published' }))).rows.map((r) => r.id)).toEqual(
      ['pub-fest'],
    );
    expect((await queryListings(env.DB, q({ kind: 'event' }))).rows.map((r) => r.id)).toEqual([
      'draft-event',
    ]);
    expect((await queryListings(env.DB, q({ country: 'jp' }))).rows.map((r) => r.id)).toEqual([
      'old-jp',
    ]);
    // February by date, March by the draft's usual month, July by date.
    expect((await queryListings(env.DB, q({ month: 2 }))).rows.map((r) => r.id)).toEqual([
      'pub-fest',
    ]);
    expect((await queryListings(env.DB, q({ month: 3 }))).rows.map((r) => r.id)).toEqual([
      'draft-event',
    ]);
    expect((await queryListings(env.DB, q({ month: 7 }))).rows.map((r) => r.id)).toEqual([
      'old-jp',
    ]);
  });

  it('searches name, id and place, and treats % and _ as plain text', async () => {
    expect((await queryListings(env.DB, q({ q: 'lantern' }))).total).toBe(1);
    expect((await queryListings(env.DB, q({ q: 'kyoto' }))).total).toBe(1);
    expect((await queryListings(env.DB, q({ q: 'draft-event' }))).total).toBe(1);
    expect((await queryListings(env.DB, q({ q: '%' }))).total).toBe(0);
    expect((await queryListings(env.DB, q({ q: 'L_ntern' }))).total).toBe(0);
  });

  it('pages 15 at a time and keeps the page in range', async () => {
    for (let i = 0; i < 20; i++) {
      await addListing({ id: `bulk-${String(i).padStart(2, '0')}`, start_date: '2027-05-01' });
    }
    const first = await queryListings(env.DB, q());
    expect(first.rows).toHaveLength(PAGE_SIZE);
    expect([first.total, first.pages, first.from, first.to]).toEqual([23, 2, 1, 15]);
    const second = await queryListings(env.DB, q({ page: 2 }));
    expect(second.rows).toHaveLength(8);
    expect([second.from, second.to]).toEqual([16, 23]);
    expect((await queryListings(env.DB, q({ page: 99 }))).page).toBe(2);
  });

  it('reports an empty result cleanly', async () => {
    const none = await queryListings(env.DB, q({ q: 'zzz' }));
    expect([none.total, none.pages, none.from, none.to]).toEqual([0, 1, 0, 0]);
  });
});

describe('statusCounts and countries', () => {
  beforeEach(async () => {
    await resetData();
    await addListing({ id: 'a', status: 'published' });
    await addListing({ id: 'b', country_id: 'jp', status: 'archived' });
  });

  it('counts per status, respecting the other filters but not the status itself', async () => {
    expect(await statusCounts(env.DB, q({ status: 'draft' }))).toEqual({
      all: 2,
      draft: 0,
      published: 1,
      archived: 1,
    });
    expect((await statusCounts(env.DB, q({ country: 'jp' }))).all).toBe(1);
  });

  it('lists only countries that have listings', async () => {
    expect((await countriesWithListings(env.DB)).map((c) => c.id)).toEqual(['jp', 'sg']);
  });
});
