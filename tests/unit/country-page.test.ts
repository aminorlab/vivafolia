import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { getCountryTiles, getPrimarySources } from '../../src/lib/db/country-page';
import { addListing, makeLive, resetData } from './fixtures';

const NOW = new Date('2026-12-07T04:00:00Z');

beforeEach(async () => {
  await resetData();
  await makeLive('sg', 'jp', 'th');
});

describe('getPrimarySources', () => {
  it('returns each listing\u2019s primary source for one country, in one query', async () => {
    await addListing({ id: 'sg-1' });
    await addListing({ id: 'sg-2' });
    await addListing({ id: 'jp-1', country_id: 'jp', locality: 'Tokyo', venue_name: 'Ueno' });
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO listing_sources (listing_id, url, domain, last_checked, is_primary) VALUES ('sg-1','https://a.example','a.example','2026-11-27',1)",
      ),
      env.DB.prepare(
        "INSERT INTO listing_sources (listing_id, url, domain, last_checked, is_primary) VALUES ('sg-1','https://b.example','b.example','2026-11-01',0)",
      ),
      env.DB.prepare(
        "INSERT INTO listing_sources (listing_id, url, domain, last_checked, is_primary) VALUES ('jp-1','https://c.example','c.example',NULL,1)",
      ),
    ]);
    const map = await getPrimarySources(env.DB, 'sg');
    expect([...map.keys()]).toEqual(['sg-1']);
    expect(map.get('sg-1')).toEqual({ domain: 'a.example', last_checked: '2026-11-27' });
  });
});

describe('getCountryTiles', () => {
  it('counts the other live countries, leaves finished listings out, and names what starts next', async () => {
    await addListing({
      id: 'jp-fest',
      country_id: 'jp',
      locality: 'Sapporo',
      venue_name: 'Odori',
      start_date: '2027-02-04',
      end_date: '2027-02-11',
    });
    await addListing({
      id: 'jp-evt',
      country_id: 'jp',
      kind: 'event',
      locality: 'Otaru',
      venue_name: 'Canal',
      start_date: '2027-02-06',
    });
    await addListing({
      id: 'jp-old',
      country_id: 'jp',
      locality: 'Tokyo',
      venue_name: 'Ueno',
      start_date: '2026-01-01',
      end_date: '2026-01-02',
    });
    await addListing({ id: 'sg-one' });
    const tiles = await getCountryTiles(env.DB, 'sg', NOW);
    expect(tiles.map((t) => t.country.id).sort()).toEqual(['jp', 'th']); // not Singapore itself, not hidden countries
    const jp = tiles.find((t) => t.country.id === 'jp')!;
    expect(jp).toMatchObject({ festivals: 1, events: 1 });
    expect(jp.next?.id).toBe('jp-fest');
    expect(tiles.find((t) => t.country.id === 'th')).toMatchObject({
      festivals: 0,
      events: 0,
      next: null,
    });
  });
});
