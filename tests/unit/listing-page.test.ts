import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  getEditions,
  getNearby,
  getSources,
  getTimes,
  resolveListing,
} from '../../src/lib/db/listing-page';
import { listPublicListings } from '../../src/lib/db/listings';
import { addListing, makeLive, resetData } from './fixtures';

const addSeries = (id: string, country = 'jp') =>
  env.DB.prepare(
    "INSERT INTO series (id, country_id, date_pattern, pattern_rule, usually_text, usual_month, created_at) VALUES (?, ?, 'announced', NULL, 'Usually early February', 2, '2026-01-01T00:00:00Z')",
  )
    .bind(id, country)
    .run();

beforeEach(async () => {
  await resetData();
  await makeLive('jp', 'sg');
});

describe('resolveListing', () => {
  it('a series address shows the current or next edition', async () => {
    await addSeries('snow');
    await addListing({
      id: 'snow-2026',
      series_id: 'snow',
      edition_year: 2026,
      country_id: 'jp',
      start_date: '2026-02-04',
      end_date: '2026-02-11',
    });
    await addListing({
      id: 'snow-2027',
      series_id: 'snow',
      edition_year: 2027,
      country_id: 'jp',
      start_date: '2027-02-04',
      end_date: '2027-02-11',
    });
    const r = await resolveListing(env.DB, 'japan', 'snow', '2026-12-07');
    expect(r).toMatchObject({ type: 'listing', listing: { id: 'snow-2027', path: '/japan/snow' } });
  });

  it('an edition id redirects to the series address', async () => {
    await addSeries('snow');
    await addListing({ id: 'snow-2027', series_id: 'snow', edition_year: 2027, country_id: 'jp' });
    expect(await resolveListing(env.DB, 'japan', 'snow-2027', '2026-12-07')).toEqual({
      type: 'redirect',
      to: '/japan/snow',
    });
  });

  it('finds a one-off listing by its id', async () => {
    await addListing({ id: 'one-off' });
    expect(await resolveListing(env.DB, 'singapore', 'one-off', '2026-12-07')).toMatchObject({
      type: 'listing',
      listing: { id: 'one-off' },
    });
  });

  it('is nothing for a typo, a draft, the wrong country or a hidden country', async () => {
    await addListing({ id: 'one-off' });
    await addListing({ id: 'a-draft', status: 'draft' });
    await addListing({ id: 'th-one', country_id: 'th' });
    expect(await resolveListing(env.DB, 'singapore', 'typo', '2026-12-07')).toBeNull();
    expect(await resolveListing(env.DB, 'singapore', 'a-draft', '2026-12-07')).toBeNull();
    expect(await resolveListing(env.DB, 'japan', 'one-off', '2026-12-07')).toBeNull();
    expect(await resolveListing(env.DB, 'thailand', 'th-one', '2026-12-07')).toBeNull();
  });
});

describe('page details', () => {
  it('reads times and sources', async () => {
    await addListing({ id: 'evt', times_mode: 'start_end' });
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO listing_times (listing_id, days, start_time, end_time, sort) VALUES ('evt','all','20:00','00:15',0)",
      ),
      env.DB.prepare(
        "INSERT INTO listing_sources (listing_id, url, domain, last_checked, is_primary) VALUES ('evt','https://a.example','a.example','2026-11-27',1)",
      ),
    ]);
    expect(await getTimes(env.DB, 'evt')).toEqual([
      { days: 'all', start_time: '20:00', end_time: '00:15', last_entry: null },
    ]);
    expect((await getSources(env.DB, 'evt'))[0]).toMatchObject({
      domain: 'a.example',
      last_checked: '2026-11-27',
      is_primary: 1,
    });
  });

  it('lists every edition of a series, newest first, including finished ones', async () => {
    await addSeries('snow');
    await addListing({
      id: 'snow-2026',
      series_id: 'snow',
      edition_year: 2026,
      country_id: 'jp',
      status: 'archived',
      start_date: '2026-02-04',
    });
    await addListing({ id: 'snow-2027', series_id: 'snow', edition_year: 2027, country_id: 'jp' });
    expect((await getEditions(env.DB, 'snow')).map((e) => e.edition_year)).toEqual([2027, 2026]);
  });

  it('finds nearby listings in the same month, and none for a lonely one', async () => {
    await addListing({ id: 'me', start_date: '2027-02-10' });
    expect(
      await getNearby(
        env.DB,
        (await listPublicListings(env.DB, { id: 'me' }))[0]!,
        '2026-12-07',
        [],
      ),
    ).toBeNull();
    await addListing({ id: 'other', start_date: '2027-02-20' });
    await addListing({ id: 'march', start_date: '2027-03-20' });
    const n = await getNearby(
      env.DB,
      (await listPublicListings(env.DB, { id: 'me' }))[0]!,
      '2026-12-07',
      [],
    );
    expect(n?.listings.map((l) => l.id)).toEqual(['other']);
  });
});
