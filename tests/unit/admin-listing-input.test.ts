import { describe, expect, it } from 'vitest';
import {
  PLACEHOLDER_NAME,
  checksToErrors,
  isHttps,
  isRealDate,
  parseListingInput,
  publishChecks,
  slugify,
  toFixCount,
} from '../../src/lib/admin/listing-input';

const TODAY = '2026-12-18';

/** A listing that is complete: every publish check passes. */
function complete(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    kind: 'festival',
    name: 'Yi Peng Lantern Festival',
    type_label: 'Lantern festival',
    category_id: 'lights',
    one_line: 'Thousands of paper lanterns released into the night sky.',
    country_id: 'th',
    location_scope: 'address',
    venue_name: 'Mae Jo University',
    locality: 'Chiang Mai',
    date_status: 'confirmed',
    start_date: '2027-11-25',
    end_date: '2027-11-26',
    cost_text: 'Free',
    is_free: true,
    official_url: 'https://example.com/yi-peng',
    sources: [{ url: 'https://example.com/yi-peng', last_checked: '2026-12-17', is_primary: true }],
    ...over,
  };
}

function parse(raw: Record<string, unknown>) {
  const r = parseListingInput(raw);
  if (!r.ok) throw new Error('unexpected: ' + JSON.stringify(r.errors));
  return r.input;
}

function errorsOf(raw: Record<string, unknown>) {
  const r = parseListingInput(raw);
  if (r.ok) throw new Error('expected errors');
  return r.errors;
}

describe('small helpers', () => {
  it('checks dates and https links', () => {
    expect(isRealDate('2027-02-29')).toBe(false);
    expect(isRealDate('2028-02-29')).toBe(true);
    expect(isRealDate('27-02-01')).toBe(false);
    expect(isHttps('https://a.com')).toBe(true);
    expect(isHttps('http://a.com')).toBe(false);
    expect(isHttps('https://')).toBe(false);
  });

  it('makes addresses from names', () => {
    expect(slugify('Sapporo Snow Festival!')).toBe('sapporo-snow-festival');
    expect(slugify('Café & Lights: Zürich')).toBe('cafe-and-lights-zurich');
    expect(slugify('!!!')).toBe('listing');
  });
});

describe('the shape of a draft', () => {
  it('accepts a bare draft with only a kind and a country', () => {
    const input = parse({ kind: 'event', country_id: 'SG' });
    expect(input.country_id).toBe('sg');
    expect(input.name).toBe('');
    expect(input.date_status).toBe('tba');
  });

  it('rejects over-long or multi-line descriptions and long types', () => {
    expect(errorsOf(complete({ one_line: 'x'.repeat(121) })).one_line).toMatch(/120/);
    expect(errorsOf(complete({ one_line: 'two\nlines of text here' })).one_line).toMatch(
      /single line/,
    );
    expect(errorsOf(complete({ type_label: 'x'.repeat(31) })).type_label).toMatch(/30/);
  });

  it('rejects links that are not https', () => {
    expect(errorsOf(complete({ official_url: 'http://x.com' })).official_url).toMatch(/https/);
    expect(errorsOf(complete({ map_url: 'maps.app/x' })).map_url).toMatch(/https/);
    expect(
      errorsOf(complete({ sources: [{ url: 'ftp://x.com', is_primary: true }] }))['sources.0.url'],
    ).toMatch(/https/);
  });

  it('rejects an end before the start, and a half pair of coordinates', () => {
    expect(
      errorsOf(complete({ start_date: '2027-03-02', end_date: '2027-03-01' })).end_date,
    ).toMatch(/before/);
    expect(errorsOf(complete({ latitude: 1.3 })).longitude).toMatch(/together/);
  });

  it('treats an end on the start day as a single day', () => {
    expect(
      parse(complete({ start_date: '2027-03-02', end_date: '2027-03-02' })).end_date,
    ).toBeNull();
  });

  it('lets only festivals cover a country, and keeps festivals out of festivals', () => {
    expect(errorsOf(complete({ kind: 'event', location_scope: 'country' })).location_scope).toMatch(
      /festivals/,
    );
    expect(errorsOf(complete({ festival_id: 'other' })).festival_id).toMatch(/inside another/);
    expect(parseListingInput(complete({ kind: 'event', festival_id: 'other' })).ok).toBe(true);
    expect(parseListingInput(complete({ kind: 'event', festival_id: 'me' }), 'me').ok).toBe(false);
  });

  it('clears the place fields for a whole country, and dates for To be announced', () => {
    const country = parse(
      complete({ location_scope: 'country', venue_name: 'X', latitude: 1, longitude: 2 }),
    );
    expect([country.venue_name, country.latitude, country.longitude]).toEqual(['', null, null]);
    const tba = parse(complete({ date_status: 'tba', typical_month: 11 }));
    expect([tba.start_date, tba.end_date]).toEqual([null, null]);
  });

  it('checks organiser names and the pattern of time rows', () => {
    expect(errorsOf(complete({ organiser_name: 'X' })).organiser_name).toMatch(/2 to 80/);
    expect(parse(complete({ organiser_name: '' })).organiser_name).toBeNull();
    expect(
      errorsOf(complete({ times_mode: 'start_end', times: [{ start_time: '25:00' }] }))[
        'times.0.start_time'
      ],
    ).toMatch(/time/);
    expect(
      errorsOf(
        complete({
          times_mode: 'start_end',
          times: [{ start_time: '19:00' }, { start_time: '20:00' }],
        }),
      ).times,
    ).toMatch(/one time/);
    expect(
      errorsOf(complete({ times_mode: 'varies', times: [{ days: ' ', start_time: '19:00' }] }))[
        'times.0.days'
      ],
    ).toMatch(/days/);
  });

  it('drops times for All day and Not announced, and picks one primary source', () => {
    expect(
      parse(complete({ times_mode: 'all_day', times: [{ start_time: '19:00' }] })).times,
    ).toEqual([]);
    const input = parse(
      complete({
        sources: [
          { url: 'https://a.com', is_primary: false },
          { url: 'https://b.com', is_primary: true },
        ],
      }),
    );
    expect(input.sources.map((s) => s.is_primary)).toEqual([false, true]);
    expect(
      parse(
        complete({ sources: [{ url: 'https://a.com' }, { url: 'https://b.com' }] }),
      ).sources.map((s) => s.is_primary),
    ).toEqual([true, false]);
    expect(
      errorsOf(complete({ sources: [{ url: 'https://a.com' }, { url: 'https://a.com' }] }))[
        'sources.1.url'
      ],
    ).toMatch(/already/);
  });

  it('keeps a yearly edition inside its year, allowing next year for late December', () => {
    const series = {
      date_pattern: 'fixed',
      pattern_rule: '11-25',
      usually_text: 'Usually late November',
    };
    expect(parseListingInput(complete({ series, edition_year: 2027 })).ok).toBe(true);
    expect(errorsOf(complete({ series, edition_year: 2026 })).edition_year).toMatch(/2027/);
    expect(
      parseListingInput(
        complete({ series, start_date: '2027-12-30', end_date: '2028-01-02', edition_year: 2028 }),
      ).ok,
    ).toBe(true);
    expect(errorsOf(complete({ series, recurrence: 'FREQ=WEEKLY;BYDAY=FR' })).recurrence).toMatch(
      /yearly/,
    );
  });
});

describe('Before you publish', () => {
  const checks = (over: Record<string, unknown> = {}) =>
    publishChecks(parse(complete(over)), TODAY);
  const failing = (over: Record<string, unknown> = {}) =>
    checks(over)
      .filter((c) => !c.ok)
      .map((c) => c.id);

  it('passes a complete listing, with the prototype’s wording', () => {
    const all = checks();
    expect(all.every((c) => c.ok)).toBe(true);
    expect(all.map((c) => c.label)).toContain('Name, kind and type');
    expect(all.map((c) => c.label)).toContain('Venue name (or choose Area)');
    expect(all.map((c) => c.label)).toContain('Official link (https)');
    expect(toFixCount(all)).toBe(0);
  });

  it('blocks the placeholder name and a missing type', () => {
    expect(failing({ name: PLACEHOLDER_NAME })).toEqual(['name']);
    expect(checksToErrors(checks({ name: '' })).name).toMatch(/name/);
    expect(checksToErrors(checks({ type_label: '' })).type_label).toMatch(/type/);
  });

  it('asks for a category, a 20 character description, a cost and an official link', () => {
    expect(failing({ category_id: null })).toEqual(['category']);
    expect(checksToErrors(checks({ one_line: 'Too short' })).one_line).toBe(
      'Write at least 20 characters in your own words.',
    );
    expect(failing({ cost_text: '', is_free: false })).toEqual(['cost']);
    expect(failing({ official_url: '' })).toEqual(['official_link']);
  });

  it('needs a start date unless dates are To be announced, which needs a usual month', () => {
    expect(failing({ start_date: null })).toEqual(['when']);
    expect(failing({ date_status: 'tba' })).toEqual(['when']);
    expect(failing({ date_status: 'tba', typical_month: 11 })).toEqual([]);
  });

  it('asks for the times its mode needs', () => {
    expect(failing({ times_mode: 'start_end' })).toEqual(['times']);
    expect(
      failing({ times_mode: 'start_end', times: [{ start_time: '19:00', end_time: '00:15' }] }),
    ).toEqual([]);
    expect(failing({ times_mode: 'sessions', times: [{ start_time: '19:45' }] })).toEqual([
      'times',
    ]);
    expect(
      failing({
        times_mode: 'sessions',
        times: [{ start_time: '19:45' }, { start_time: '20:45' }],
      }),
    ).toEqual([]);
    expect(
      failing({ times_mode: 'varies', times: [{ days: 'all', start_time: '19:45' }] }),
    ).toEqual(['times']);
    expect(
      failing({ times_mode: 'varies', times: [{ days: '24 & 31 Dec', start_time: '19:45' }] }),
    ).toEqual([]);
  });

  it('asks for a venue and city, or a city or region for an area, nothing for a country', () => {
    expect(failing({ venue_name: '' })).toEqual(['venue']);
    expect(failing({ locality: '' })).toEqual(['venue']);
    expect(failing({ location_scope: 'area', venue_name: '', locality: '' })).toEqual(['venue']);
    expect(
      failing({ location_scope: 'area', venue_name: '', locality: '', admin_area: 'Hokkaido' }),
    ).toEqual([]);
    expect(failing({ location_scope: 'country' })).toEqual([]);
  });

  it('needs a source checked in the last 60 days', () => {
    expect(failing({ sources: [] })).toEqual(['source']);
    expect(failing({ sources: [{ url: 'https://a.com', last_checked: null }] })).toEqual([
      'source',
    ]);
    expect(failing({ sources: [{ url: 'https://a.com', last_checked: '2026-10-18' }] })).toEqual([
      'source',
    ]);
    expect(failing({ sources: [{ url: 'https://a.com', last_checked: '2026-10-19' }] })).toEqual(
      [],
    );
  });

  it('needs a source checked today before marking postponed or cancelled', () => {
    const old = [{ url: 'https://a.com', last_checked: '2026-12-10' }];
    expect(failing({ change_status: 'cancelled', sources: old })).toEqual(['change_source']);
    expect(failing({ change_status: 'postponed' })).toEqual([]);
    expect(
      failing({
        change_status: 'cancelled',
        sources: [{ url: 'https://a.com', last_checked: TODAY }],
      }),
    ).toEqual([]);
  });

  it('asks a yearly listing how its dates repeat', () => {
    const series = { date_pattern: 'fixed', usually_text: 'Usually late November' };
    expect(failing({ series })).toEqual(['every_year']);
    expect(failing({ series: { ...series, pattern_rule: '11-25' } })).toEqual([]);
    expect(failing({ series: { date_pattern: 'announced' } })).toEqual([]);
  });

  it('counts what is left for the Publish button', () => {
    expect(toFixCount(checks({ category_id: null, one_line: '', official_url: '' }))).toBe(3);
  });
});
