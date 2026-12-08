import { describe, expect, it } from 'vitest';
import { parseSaved, serialiseSaved } from '../../src/lib/destination';
import type { CountryOpt, PlaceOpt } from '../../src/lib/landing-view';

const countries: CountryOpt[] = [{ slug: 'japan', name: 'Japan', region: 'East Asia', count: 2 }];
const places: PlaceOpt[] = [
  {
    kind: 'city',
    slug: 'sapporo',
    name: 'Sapporo',
    countrySlug: 'japan',
    countryName: 'Japan',
    upcoming: 1,
  },
];

describe('saved destination', () => {
  it('round-trips a country, a place and "anywhere"', () => {
    for (const where of [
      { type: 'country' as const, slug: 'japan' },
      { type: 'place' as const, slug: 'sapporo' },
    ]) {
      expect(parseSaved(serialiseSaved(where), countries, places)).toEqual({ where });
    }
    expect(parseSaved(serialiseSaved(null), countries, places)).toEqual({ where: null });
  });

  it('ignores nothing-saved, garbage, and places that are no longer live', () => {
    expect(parseSaved(null, countries, places)).toBeNull();
    expect(parseSaved('', countries, places)).toBeNull();
    expect(parseSaved('not json', countries, places)).toBeNull();
    expect(parseSaved('{"type":"country","slug":"taiwan"}', countries, places)).toBeNull();
    expect(parseSaved('{"type":"place","slug":"gone"}', countries, places)).toBeNull();
    expect(parseSaved('{"type":"other","slug":"japan"}', countries, places)).toBeNull();
  });
});
