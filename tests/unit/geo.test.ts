import { describe, expect, it } from 'vitest';
import borders from '../../src/data/borders.json';
import { countryAt } from '../../src/lib/geo';

// Well-known places, as [lat, lon].
const PLACES: [string, number, number, string | null][] = [
  ['Marina Bay, Singapore', 1.2834, 103.8607, 'singapore'],
  ['Orchard Road, Singapore', 1.3048, 103.8318, 'singapore'],
  ['Johor Bahru, Malaysia (1 km north of Singapore)', 1.4927, 103.7414, 'malaysia'],
  ['Kuala Lumpur', 3.139, 101.6869, 'malaysia'],
  ['Batu Caves', 3.2379, 101.684, 'malaysia'],
  ['Chiang Mai', 18.7883, 98.9853, 'thailand'],
  ['Bangkok', 13.7563, 100.5018, 'thailand'],
  ['Seoul', 37.5665, 126.978, 'south-korea'],
  ['Jeju', 33.4996, 126.5312, 'south-korea'],
  ['Sapporo', 43.0618, 141.3545, 'japan'],
  ['Okinawa (Naha)', 26.2124, 127.6809, 'japan'],
  ['Taipei', 25.033, 121.5654, 'taiwan'],
  ['London', 51.5072, -0.1276, null],
  ['Sydney', -33.8688, 151.2093, null],
  ['Middle of the Pacific', 0, -150, null],
];

describe('countryAt', () => {
  it.each(PLACES)('%s', (_name, lat, lon, expected) => {
    expect(countryAt(lat, lon, borders)).toBe(expected);
  });

  it('counts a spot just off the coast (a ferry, a pier) as in the country', () => {
    expect(countryAt(1.24, 103.86, borders)).toBe('singapore'); // in the Singapore Strait, near the city
  });

  it('keeps the outlines small enough to bundle', () => {
    expect(JSON.stringify(borders).length).toBeLessThan(100_000);
  });
});
