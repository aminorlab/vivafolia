import { describe, expect, it } from 'vitest';
import { formatDateSpan } from '../../src/lib/format';
import {
  breadcrumbJsonLd,
  canonicalUrl,
  countryDescription,
  countryJsonLd,
  countryTitle,
  faqJsonLd,
  jsonLdScript,
  listingDescription,
  listingJsonLd,
  listingTitle,
  shareImage,
  siteJsonLd,
} from '../../src/lib/seo';
import { listing } from './listing-factory';

const sapporo = listing({
  id: 'sapporo-snow-festival-2027',
  series_id: 'sapporo-snow-festival',
  edition_year: 2027,
  name: 'Sapporo Snow Festival',
  venue_name: 'Odori Park, Susukino & Tsudome',
  locality: 'Sapporo',
  admin_area: 'Hokkaido',
  location_scope: 'area',
  cost_text: 'Free entry to main sites',
  path: '/japan/sapporo-snow-festival',
});

describe('formatDateSpan', () => {
  it('reads like a sentence', () => {
    expect(formatDateSpan('2027-02-04', '2027-02-11')).toBe('4–11 February 2027');
    expect(formatDateSpan('2027-01-28', '2027-02-02')).toBe('28 January – 2 February 2027');
    expect(formatDateSpan('2026-11-17', '2027-01-03')).toBe('17 November 2026 – 3 January 2027');
    expect(formatDateSpan('2027-01-22', null)).toBe('22 January 2027');
  });
});

describe('title and canonical', () => {
  it('names the edition year and what the page has', () => {
    expect(listingTitle(sapporo)).toBe(
      'Sapporo Snow Festival 2027: dates, times & map · Vivafolia',
    );
  });
  it('does not promise dates when there are none', () => {
    expect(
      listingTitle(listing({ date_status: 'tba', start_date: null, end_date: null })),
    ).toContain('usual dates');
  });
  it('is always the permanent address', () => {
    expect(canonicalUrl('/japan/sapporo-snow-festival')).toBe(
      'https://vivafolia.com/japan/sapporo-snow-festival',
    );
    expect(canonicalUrl('/japan/x', 'https://example.test/')).toBe('https://example.test/japan/x');
  });
});

describe('description', () => {
  it('uses the dates, place and cost, and stays within 160 characters', () => {
    const d = listingDescription(sapporo);
    expect(d).toBe(
      'Sapporo Snow Festival 2027 runs 4–11 February 2027 in Odori Park, Susukino & Tsudome, Sapporo. Free entry to main sites. Dates, times, map and official link.',
    );
    expect(d.length).toBeLessThanOrEqual(160);
  });
  it('says "is on" for one day and "at" for a venue', () => {
    const d = listingDescription(
      listing({
        name: 'Symphony',
        start_date: '2027-02-20',
        end_date: null,
        location_scope: 'address',
        venue_name: 'Botanic Gardens',
        locality: 'Singapore',
      }),
    );
    expect(d.startsWith('Symphony is on 20 February 2027 at Botanic Gardens, Singapore.')).toBe(
      true,
    );
  });
  it('is honest about expected and unannounced dates', () => {
    expect(listingDescription(listing({ date_status: 'expected' }))).toContain('expected');
    expect(listingDescription(listing({ date_status: 'expected' }))).toContain(
      'still to be confirmed',
    );
    const tba = listingDescription(
      listing({
        date_status: 'tba',
        start_date: null,
        end_date: null,
        usually_text: 'Usually early February',
      }),
    );
    expect(tba).toContain('dates not announced yet, usually early February');
    expect(tba).not.toMatch(/runs|is on/);
  });
  it('talks about the whole country for a country-wide listing', () => {
    expect(
      listingDescription(listing({ location_scope: 'country', country_name: 'Singapore' })),
    ).toContain('across Singapore');
  });
  it('never goes over 160 characters, however long the facts are', () => {
    const d = listingDescription(
      listing({
        name: 'An Extremely Long Festival Name '.repeat(3),
        cost_text:
          'Tickets from 20 dollars, children free, concessions available at the gate'.repeat(2),
      }),
    );
    expect(d.length).toBeLessThanOrEqual(160);
  });
});

describe('Event structured data', () => {
  const url = 'https://vivafolia.com/japan/sapporo-snow-festival';

  it('is produced for confirmed dates only', () => {
    expect(listingJsonLd(sapporo, url)).not.toBeNull();
    expect(listingJsonLd(listing({ date_status: 'expected' }), url)).toBeNull();
    expect(
      listingJsonLd(listing({ date_status: 'tba', start_date: null, end_date: null }), url),
    ).toBeNull();
  });

  it('has what Google needs: type, name, dates, status, location', () => {
    expect(listingJsonLd(sapporo, url)).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'Festival',
      name: 'Sapporo Snow Festival 2027',
      startDate: '2027-02-04',
      endDate: '2027-02-11',
      eventStatus: 'https://schema.org/EventScheduled',
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      url,
      location: {
        '@type': 'Place',
        name: 'Odori Park, Susukino & Tsudome',
        address: {
          '@type': 'PostalAddress',
          addressLocality: 'Sapporo',
          addressRegion: 'Hokkaido',
          addressCountry: 'JP',
        },
      },
    });
  });

  it('uses Event for events, and leaves out an end date that is the start date', () => {
    const e = listingJsonLd(
      listing({ kind: 'event', start_date: '2027-02-20', end_date: null }),
      url,
    );
    expect(e?.['@type']).toBe('Event');
    expect(e).not.toHaveProperty('endDate');
  });

  it('follows change_status', () => {
    expect(listingJsonLd(listing({ change_status: 'cancelled' }), url)?.eventStatus).toBe(
      'https://schema.org/EventCancelled',
    );
    const p = listingJsonLd(
      listing({ change_status: 'postponed', rescheduled_from: '2027-01-10' }),
      url,
    );
    expect(p?.eventStatus).toBe('https://schema.org/EventPostponed');
    expect(p?.previousStartDate).toBe('2027-01-10');
  });

  it('gives a country-wide listing a country as its place, and leaves out empty address parts', () => {
    const c = listingJsonLd(
      listing({
        location_scope: 'country',
        country_id: 'sg',
        country_name: 'Singapore',
        locality: '',
        admin_area: '',
        venue_name: '',
      }),
      url,
    );
    expect(c?.location).toEqual({
      '@type': 'Place',
      name: 'Singapore',
      address: { '@type': 'PostalAddress', addressCountry: 'SG' },
    });
  });

  it('adds organiser, free entry and coordinates only when known', () => {
    const d = listingJsonLd(
      listing({ organiser_name: 'The Committee', is_free: 1, latitude: 43.06, longitude: 141.35 }),
      url,
    );
    expect(d?.organizer).toEqual({ '@type': 'Organization', name: 'The Committee' });
    expect(d?.isAccessibleForFree).toBe(true);
    expect((d?.location as { geo: unknown }).geo).toEqual({
      '@type': 'GeoCoordinates',
      latitude: 43.06,
      longitude: 141.35,
    });
    const plain = listingJsonLd(listing({ organiser_name: null, is_free: 0 }), url);
    expect(plain).not.toHaveProperty('organizer');
    expect(plain).not.toHaveProperty('isAccessibleForFree');
  });
});

describe('jsonLdScript', () => {
  it('cannot be broken out of its script tag', () => {
    const out = jsonLdScript({ name: '</script><script>alert(1)</script>' });
    expect(out).not.toContain('<');
    expect(JSON.parse(out).name).toBe('</script><script>alert(1)</script>');
  });
});

describe('Country page metadata', () => {
  it('has the title from DESIGN.md', () => {
    expect(countryTitle('Singapore')).toBe('Festivals & events in Singapore | by Vivafolia');
  });
  it('describes the counts and what is next, within 160 characters', () => {
    const d = countryDescription('Japan', 1, 1, {
      name: 'Sapporo Snow Festival 2027',
      when: '4 – 11 Feb 2027',
    });
    expect(d).toBe(
      '1 festival and 1 event in Japan, soonest first, each with dates, a map and a link to the official site. Next up: Sapporo Snow Festival 2027, 4 – 11 Feb 2027.',
    );
    expect(d.length).toBeLessThanOrEqual(160);
  });
  it('drops "Next up" rather than go over 160, and copes with an empty country', () => {
    const long = countryDescription('Singapore', 12, 30, {
      name: 'A Very Long Festival Name Indeed',
      when: 'Thu 4 – Thu 11 February 2027',
    });
    expect(long).not.toContain('Next up');
    expect(long.length).toBeLessThanOrEqual(160);
    expect(countryDescription('Nowhere', 0, 0, null)).toBe(
      'Festivals and events in Nowhere, soonest first, each with dates, a map and a link to the official site.',
    );
  });
  it('lists each listing page once, in order, as an ItemList', () => {
    expect(countryJsonLd(['/japan/a', '/japan/b', '/japan/a'])).toEqual({
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, url: 'https://vivafolia.com/japan/a' },
        { '@type': 'ListItem', position: 2, url: 'https://vivafolia.com/japan/b' },
      ],
    });
  });
});

describe('structured data for search and answer engines', () => {
  it('says who the site is: a WebSite and an Organization, with no profiles declared', () => {
    const [site, org] = siteJsonLd();
    expect(site).toMatchObject({
      '@type': 'WebSite',
      name: 'Vivafolia',
      url: 'https://vivafolia.com/',
    });
    expect(org).toMatchObject({ '@type': 'Organization', name: 'Vivafolia' });
    expect(org).not.toHaveProperty('sameAs');
    expect(String(org!.logo)).toBe('https://vivafolia.com/logo/apple-touch-icon.png');
  });

  it('gives every breadcrumb step an address, in order', () => {
    const b = breadcrumbJsonLd([
      { name: 'Vivafolia', path: '/' },
      { name: 'Japan', path: '/japan' },
      { name: 'Sapporo Snow Festival 2027', path: '/japan/sapporo-snow-festival' },
    ]) as { itemListElement: { position: number; name: string; item: string }[] };
    expect(b.itemListElement.map((i) => i.position)).toEqual([1, 2, 3]);
    expect(b.itemListElement[2]).toMatchObject({
      name: 'Sapporo Snow Festival 2027',
      item: 'https://vivafolia.com/japan/sapporo-snow-festival',
    });
  });

  it('turns the quick answers into question and answer pairs, and says nothing when there are none', () => {
    const f = faqJsonLd([{ question: 'Is it free?', answer: 'Yes, entry is free.' }]) as {
      '@type': string;
      mainEntity: { name: string; acceptedAnswer: { text: string } }[];
    };
    expect(f['@type']).toBe('FAQPage');
    expect(f.mainEntity[0]).toMatchObject({
      name: 'Is it free?',
      acceptedAnswer: { text: 'Yes, entry is free.' },
    });
    expect(faqJsonLd([])).toBeNull();
  });

  it('adds the listing photo to the event, and leaves it out when there is none', () => {
    const url = 'https://vivafolia.com/japan/x';
    expect(
      listingJsonLd(listing({ image_key: 'listings/japan/abc123abc123.webp' }), url),
    ).toMatchObject({
      image: 'https://vivafolia.com/img/listings/japan/abc123abc123.webp',
    });
    expect(listingJsonLd(listing({ image_key: null }), url)).not.toHaveProperty('image');
  });

  it('shares the page photo, or the Vivafolia card when the page has none', () => {
    expect(shareImage('countries/japan/abc123abc123.webp')).toBe(
      'https://vivafolia.com/img/countries/japan/abc123abc123.webp',
    );
    expect(shareImage(null)).toBe('https://vivafolia.com/og/default.png');
  });
});
