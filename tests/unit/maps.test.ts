import { describe, expect, it } from 'vitest';
import { appleMapLink, mapLink, mapQuery, placeLine, type MapSource } from '../../src/lib/maps';

const base: MapSource = {
  location_scope: 'address',
  venue_name: 'Gardens by the Bay',
  street: '18 Marina Gardens Drive',
  locality: 'Singapore',
  admin_area: '',
  postal_code: '018953',
  latitude: null,
  longitude: null,
  map_url: '',
  country_name: 'Singapore',
};

describe('map links', () => {
  it('has no link for a country-wide listing', () => {
    expect(mapLink({ ...base, location_scope: 'country' })).toBeNull();
    expect(appleMapLink({ ...base, location_scope: 'country' })).toBeNull();
  });
  it('prefers a pasted map_url', () => {
    expect(mapLink({ ...base, map_url: 'https://maps.app.goo.gl/abc' })).toBe(
      'https://maps.app.goo.gl/abc',
    );
    expect(appleMapLink({ ...base, map_url: 'https://maps.app.goo.gl/abc' })).toBeNull();
  });
  it('uses coordinates next', () => {
    const c = { ...base, latitude: 1.2816, longitude: 103.8636 };
    expect(mapLink(c)).toBe('https://www.google.com/maps/search/?api=1&query=1.2816,103.8636');
    expect(appleMapLink(c)).toBe('https://maps.apple.com/?q=1.2816,103.8636');
  });
  it('otherwise searches the address, leaving out empty and repeated parts', () => {
    // The city equals the country, so it is left out.
    expect(mapQuery(base)).toBe('Gardens by the Bay, 18 Marina Gardens Drive, 018953, Singapore');
    expect(
      mapQuery({
        ...base,
        venue_name: 'Odori Park',
        street: '',
        locality: 'Sapporo',
        admin_area: 'Hokkaido',
        postal_code: '',
        country_name: 'Japan',
      }),
    ).toBe('Odori Park, Sapporo, Hokkaido, Japan');
    // A region that repeats the city is left out.
    expect(
      mapQuery({
        ...base,
        venue_name: 'Ueno Park',
        street: '',
        postal_code: '',
        locality: 'Tokyo',
        admin_area: 'Tokyo',
        country_name: 'Japan',
      }),
    ).toBe('Ueno Park, Tokyo, Japan');
  });
  it('URL-encodes the query, for Google and for Apple', () => {
    const l = { ...base, venue_name: 'Café & Bar', street: '', postal_code: '' };
    expect(mapLink(l)).toBe(
      'https://www.google.com/maps/search/?api=1&query=' +
        encodeURIComponent('Café & Bar, Singapore'),
    );
    expect(appleMapLink(l)).toBe(
      'https://maps.apple.com/?q=' + encodeURIComponent('Café & Bar, Singapore'),
    );
  });
  it('builds the place line without repeats', () => {
    expect(placeLine({ locality: 'Sapporo', admin_area: 'Hokkaido', country_name: 'Japan' })).toBe(
      'Sapporo, Hokkaido, Japan',
    );
    expect(placeLine({ locality: 'Singapore', admin_area: '', country_name: 'Singapore' })).toBe(
      'Singapore',
    );
  });
});
