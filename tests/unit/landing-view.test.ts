import { describe, expect, it } from 'vitest';
import { monthWindow } from '../../src/lib/country-view';
import {
  inWhere,
  panelCounts,
  parsePicks,
  popularCities,
  picksToQuery,
  resultGroups,
  rowOf,
  sentenceWords,
  slugify,
  suggest,
  visibleRows,
  type CategoryOpt,
  type CountryOpt,
  type PlaceOpt,
} from '../../src/lib/landing-view';
import { listing } from './listing-factory';

const slots = monthWindow('2026-12-07');
const places: PlaceOpt[] = [
  {
    kind: 'city',
    slug: 'sapporo',
    name: 'Sapporo',
    countrySlug: 'japan',
    countryName: 'Japan',
    upcoming: 1,
  },
  {
    kind: 'region',
    slug: 'hokkaido',
    name: 'Hokkaido',
    countrySlug: 'japan',
    countryName: 'Japan',
    upcoming: 1,
  },
];
const countries: CountryOpt[] = [
  { slug: 'japan', name: 'Japan', region: 'East Asia', count: 3 },
  { slug: 'singapore', name: 'Singapore', region: 'Southeast Asia', count: 1 },
];
const categories: CategoryOpt[] = [
  { id: 'lights', label: 'Lights', phrase: 'light festivals', bg: '#000', svg: '' },
  { id: 'food', label: 'Food', phrase: 'food', bg: '#000', svg: '' },
];

const snow = rowOf(
  listing({ id: 'snow', name: 'Snow', start_date: '2027-02-04', end_date: '2027-02-11' }),
);
const japanWide = rowOf(
  listing({
    id: 'wide',
    location_scope: 'country',
    locality: '',
    admin_area: '',
    start_date: '2027-02-05',
  }),
);
const sgFood = rowOf(
  listing({
    id: 'sg',
    category_id: 'food',
    country_slug: 'singapore',
    country_name: 'Singapore',
    locality: 'Singapore',
    admin_area: '',
    start_date: '2026-12-20',
    end_date: null,
  }),
);
const rows = [snow, japanWide, sgFood];

describe('slugify', () => {
  it('makes lowercase address-safe names', () => {
    expect(slugify('Kuala Lumpur')).toBe('kuala-lumpur');
    expect(slugify('Chiang Mai')).toBe('chiang-mai');
    expect(slugify('Zürich')).toBe('zurich');
  });
});

describe('parsePicks and picksToQuery', () => {
  const parse = (q: string) =>
    parsePicks(new URLSearchParams(q), ['lights', 'food'], ['japan', 'singapore'], ['sapporo']);

  it('reads every pick, with places and countries in lowercase', () => {
    expect(parse('place=SAPPORO&category=lights&month=2')).toEqual({
      where: { type: 'place', slug: 'sapporo' },
      category: 'lights',
      month: 2,
    });
    expect(parse('country=japan').where).toEqual({ type: 'country', slug: 'japan' });
  });

  it('ignores anything unknown or out of range', () => {
    expect(parse('country=mars&category=x&month=13')).toEqual({
      where: null,
      category: null,
      month: null,
    });
    expect(parse('month=abc').month).toBeNull();
  });

  it('a place wins over a country', () => {
    expect(parse('country=japan&place=sapporo').where?.type).toBe('place');
  });

  it('round-trips to a link', () => {
    const p = parse('country=japan&category=food&month=2');
    expect(picksToQuery(p)).toBe('?country=japan&category=food&month=2');
    expect(picksToQuery({ where: null, category: null, month: null })).toBe('');
  });
});

describe('inWhere', () => {
  it('matches a country', () => {
    expect(inWhere(snow, { type: 'country', slug: 'japan' }, places)).toBe(true);
    expect(inWhere(sgFood, { type: 'country', slug: 'japan' }, places)).toBe(false);
  });

  it('matches a city or region, plus country-wide festivals of that country', () => {
    expect(inWhere(snow, { type: 'place', slug: 'sapporo' }, places)).toBe(true);
    expect(inWhere(snow, { type: 'place', slug: 'hokkaido' }, places)).toBe(true);
    expect(inWhere(japanWide, { type: 'place', slug: 'sapporo' }, places)).toBe(true);
    expect(inWhere(sgFood, { type: 'place', slug: 'sapporo' }, places)).toBe(false);
  });

  it('matches everything while nothing is picked', () => {
    expect(inWhere(sgFood, null, places)).toBe(true);
  });
});

describe('visibleRows', () => {
  it('combines the three picks', () => {
    const all = { where: null, category: null, month: null };
    expect(visibleRows(rows, all, places, slots)).toHaveLength(3);
    expect(visibleRows(rows, { ...all, month: 2 }, places, slots).map((r) => r.id)).toEqual([
      'snow',
      'wide',
    ]);
    expect(
      visibleRows(
        rows,
        { where: { type: 'country', slug: 'japan' }, category: 'lights', month: 2 },
        places,
        slots,
      ).map((r) => r.id),
    ).toEqual(['snow', 'wide']);
    expect(visibleRows(rows, { ...all, category: 'food', month: 2 }, places, slots)).toEqual([]);
  });
});

describe('panelCounts', () => {
  it('counts each panel with the other picks applied, not its own', () => {
    const picks = {
      where: { type: 'country' as const, slug: 'japan' },
      category: 'lights',
      month: 2,
    };
    const c = panelCounts(rows, picks, places, slots);
    expect(c.categories.get('lights')).toBe(2); // Japan, February
    expect(c.categories.get('food')).toBeUndefined();
    expect(c.months[2]).toBe(2); // Feb is slot 2 from December: Japan, lights
    expect(c.countries.get('singapore')).toBeUndefined(); // lights in February: none in Singapore
    expect(c.countries.get('japan')).toBe(2);
  });
});

describe('sentenceWords', () => {
  it('reads "everything, anywhere, coming up next" by default', () => {
    expect(
      sentenceWords({ where: null, category: null, month: null }, categories, countries, places),
    ).toEqual({
      what: 'everything',
      where: 'anywhere',
      when: 'coming up next',
    });
  });

  it('reflects the picks', () => {
    expect(
      sentenceWords(
        { where: { type: 'place', slug: 'sapporo' }, category: 'lights', month: 2 },
        categories,
        countries,
        places,
      ),
    ).toEqual({ what: 'light festivals', where: 'in Sapporo', when: 'in February' });
  });
});

describe('resultGroups', () => {
  const xmas = rowOf(
    listing({ id: 'xmas', name: 'Xmas', start_date: '2026-11-17', end_date: '2027-01-03' }),
  );
  const lantern = rowOf(
    listing({ id: 'lantern', name: 'Lantern', start_date: '2026-12-11', end_date: '2027-01-31' }),
  );

  it('groups by start month while no month is picked (running listings sit in this month)', () => {
    const feb = rowOf(
      listing({ id: 'feb', name: 'Feb', start_date: '2027-02-04', end_date: null }),
    );
    expect(
      resultGroups([xmas, lantern, feb], null, slots, '2026-12-07').map((g) => g.title),
    ).toEqual(['December 2026', 'February 2027']);
  });

  it('one group named for the picked month, even when listings started earlier', () => {
    for (const [month, title] of [
      [12, 'December 2026'],
      [1, 'January 2027'],
    ] as const) {
      const g = resultGroups([xmas, lantern], month, slots, '2026-12-07');
      expect(g).toHaveLength(1);
      expect(g[0]!.title).toBe(title);
      expect(g[0]!.listings.map((r) => r.id)).toEqual(['xmas', 'lantern']);
    }
  });

  it('no group when the picked month has nothing', () => {
    expect(resultGroups([], 3, slots, '2026-12-07')).toEqual([]);
  });
});

describe('where search suggestions', () => {
  it('suggests cities, regions and countries, names that start with the text first', () => {
    const s = suggest('s', countries, places);
    expect(s.map((x) => x.label)).toEqual(['Sapporo', 'Singapore']);
    expect(suggest('hok', countries, places)[0]).toMatchObject({
      type: 'place',
      slug: 'hokkaido',
      sub: 'Region · Japan',
    });
    expect(suggest('jap', countries, places)[0]).toMatchObject({
      type: 'country',
      slug: 'japan',
      sub: 'Country',
    });
  });

  it('matches the start of any word and ignores accents and case', () => {
    const kl: PlaceOpt = {
      kind: 'city',
      slug: 'kuala-lumpur',
      name: 'Kuala Lumpur',
      countrySlug: 'malaysia',
      countryName: 'Malaysia',
      upcoming: 2,
    };
    expect(suggest('LUMP', countries, [kl]).map((x) => x.slug)).toEqual(['kuala-lumpur']);
    expect(suggest('zur', countries, [{ ...kl, name: 'Zürich', slug: 'zurich' }]).length).toBe(1);
  });

  it('does not list a city twice when a country has the same name', () => {
    const sg: PlaceOpt = {
      kind: 'city',
      slug: 'singapore',
      name: 'Singapore',
      countrySlug: 'singapore',
      countryName: 'Singapore',
      upcoming: 9,
    };
    expect(suggest('sing', countries, [sg]).map((x) => x.type)).toEqual(['country']);
  });

  it('is empty for no text or no match, and respects the limit', () => {
    expect(suggest('', countries, places)).toEqual([]);
    expect(suggest('zzz', countries, places)).toEqual([]);
    expect(suggest('s', countries, places, 1)).toHaveLength(1);
  });

  it('Popular is the busiest cities only', () => {
    expect(popularCities(places).map((p) => p.slug)).toEqual(['sapporo']);
  });
});
