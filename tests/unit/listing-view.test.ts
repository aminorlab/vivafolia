import { describe, expect, it } from 'vitest';
import {
  chooseEdition,
  dateStatusLine,
  displayName,
  editionTable,
  pickNearby,
  quickAnswers,
  timeLines,
  whenFacts,
} from '../../src/lib/listing-view';
import type { PublicListing } from '../../src/lib/types';

function listing(over: Partial<PublicListing> = {}): PublicListing {
  return {
    id: 'x',
    series_id: null,
    edition_year: null,
    kind: 'festival',
    name: 'Test Fest',
    type_label: 'Festival',
    category_id: 'lights',
    festival_id: null,
    one_line: 'A sample listing with enough words.',
    country_id: 'jp',
    country_slug: 'japan',
    country_name: 'Japan',
    path: '/japan/x',
    page_kind: 'automatic',
    location_scope: 'address',
    venue_name: 'Odori Park',
    street: '',
    street2: '',
    locality: 'Sapporo',
    admin_area: 'Hokkaido',
    postal_code: '',
    latitude: null,
    longitude: null,
    map_url: '',
    venue_tz: 'Asia/Tokyo',
    date_status: 'confirmed',
    start_date: '2027-02-04',
    end_date: '2027-02-11',
    month_hint: 2,
    usually_text: null,
    times_mode: 'all_day',
    recurrence: null,
    change_status: 'none',
    rescheduled_from: null,
    when_override: null,
    cost_text: 'Free',
    is_free: 1,
    official_url: 'https://example.com/',
    organiser_name: null,
    image_key: null,
    image_w: null,
    image_h: null,
    image_alt: '',
    image_credit: '',
    updated_at: '2026-12-01T00:00:00Z',
    ...over,
  };
}

describe('chooseEdition', () => {
  const e2026 = listing({
    id: 'f-2026',
    series_id: 'f',
    edition_year: 2026,
    start_date: '2026-02-04',
    end_date: '2026-02-11',
  });
  const e2027 = listing({
    id: 'f-2027',
    series_id: 'f',
    edition_year: 2027,
    start_date: '2027-02-04',
    end_date: '2027-02-11',
  });
  const e2028 = listing({
    id: 'f-2028',
    series_id: 'f',
    edition_year: 2028,
    start_date: null,
    end_date: null,
    date_status: 'tba',
  });

  it('shows the next edition, not a finished one', () => {
    expect(chooseEdition([e2026, e2027], '2026-12-07')?.id).toBe('f-2027');
  });
  it('shows the current edition while it is running', () => {
    expect(chooseEdition([e2026, e2027], '2027-02-08')?.id).toBe('f-2027');
  });
  it('shows an undated edition once the dated ones are over', () => {
    expect(chooseEdition([e2026, e2027, e2028], '2027-03-01')?.id).toBe('f-2028');
  });
  it('prefers a dated upcoming edition to an undated one', () => {
    expect(chooseEdition([e2028, e2027], '2026-12-07')?.id).toBe('f-2027');
  });
  it('falls back to the latest edition when all are over', () => {
    expect(chooseEdition([e2026, e2027], '2028-01-01')?.id).toBe('f-2027');
  });
  it('returns null for nothing', () => {
    expect(chooseEdition([], '2026-12-07')).toBeNull();
  });
});

describe('wording', () => {
  it('adds the year to editions only', () => {
    expect(displayName({ name: 'Sapporo Snow Festival', edition_year: 2027 })).toBe(
      'Sapporo Snow Festival 2027',
    );
    expect(displayName({ name: 'Symphony in the Gardens', edition_year: null })).toBe(
      'Symphony in the Gardens',
    );
  });
  it('says dates are confirmed, with the source and when it was checked', () => {
    const s = dateStatusLine(listing(), {
      url: 'https://sapporo.travel',
      domain: 'sapporo.travel',
      note: null,
      last_checked: '2026-11-27',
      is_primary: 1,
    });
    expect(s).toEqual({
      label: '✓ Dates confirmed',
      tone: 'confirmed',
      source: 'From sapporo.travel · checked 27 Nov 2026',
    });
  });
  it('is honest about expected and unannounced dates and unchecked sources', () => {
    expect(dateStatusLine(listing({ date_status: 'expected' }), null).label).toBe(
      'Expected dates · to be confirmed',
    );
    const tba = dateStatusLine(listing({ date_status: 'tba' }), {
      url: 'https://a.example',
      domain: 'a.example',
      note: null,
      last_checked: null,
      is_primary: 1,
    });
    expect(tba.label).toBe('Dates not announced yet');
    expect(tba.source).toBe('From a.example · not checked yet');
  });
  it('says "Usually …" while dates are not announced', () => {
    const l = listing({
      start_date: null,
      end_date: null,
      date_status: 'tba',
      usually_text: 'Usually early February',
    });
    expect(whenFacts(l)).toEqual({
      main: 'Dates not announced yet',
      sub: 'Usually early February',
    });
    const a = quickAnswers(l, []);
    expect(a[0]!.answer).toBe('The dates haven’t been announced yet. It’s usually early February.');
  });
  it('shows times in local time and says "next day"', () => {
    const l = listing({ times_mode: 'start_end' });
    expect(
      timeLines(l, [{ days: 'all', start_time: '20:00', end_time: '00:15', last_entry: null }]),
    ).toEqual([{ label: '', text: '8 pm – 12:15 am (next day)' }]);
    expect(timeLines(listing({ times_mode: 'tba' }), [])[0]!.text).toBe('Not announced yet');
  });
  it('answers the cost question without overclaiming', () => {
    expect(
      quickAnswers(listing({ is_free: 1, cost_text: 'Free entry to main sites' }), [])[2]!.answer,
    ).toBe('Yes. As published: Free entry to main sites.');
    expect(
      quickAnswers(listing({ is_free: 0, cost_text: 'See official site' }), [])[2]!.answer,
    ).toBe('As published: See official site.');
    expect(quickAnswers(listing({ cost_text: '' }), [])[2]!.answer).toBe(
      'The cost hasn’t been listed yet.',
    );
  });
  it('says where, including country-wide listings', () => {
    expect(quickAnswers(listing({ location_scope: 'country' }), [])[1]!.answer).toBe(
      'All across Japan.',
    );
    expect(quickAnswers(listing(), [])[1]!.answer).toBe('At Odori Park in Sapporo, Hokkaido.');
  });
});

describe('pickNearby', () => {
  const me = listing({ id: 'me', admin_area: 'Hokkaido', locality: 'Sapporo' });
  const inRegion = (id: string) => listing({ id, admin_area: 'Hokkaido', locality: 'Otaru' });
  const elsewhere = (id: string) => listing({ id, admin_area: 'Kanto', locality: 'Tokyo' });

  it('uses the same region when it has at least 2 others', () => {
    const r = pickNearby(me, [
      me,
      inRegion('a'),
      inRegion('b'),
      inRegion('c'),
      inRegion('d'),
      elsewhere('e'),
    ]);
    expect(r?.scope).toBe('region');
    expect(r?.label).toBe('Hokkaido');
    expect(r?.listings.map((l) => l.id)).toEqual(['a', 'b', 'c']); // 3 at most
  });
  it('widens to the country when the region has fewer than 2', () => {
    const r = pickNearby(me, [me, inRegion('a'), elsewhere('e')]);
    expect(r?.scope).toBe('country');
    expect(r?.label).toBe('Japan');
    expect(r?.listings.map((l) => l.id)).toEqual(['a', 'e']);
  });
  it('shows nothing rather than an empty block', () => {
    expect(pickNearby(me, [me])).toBeNull();
    expect(pickNearby(me, [])).toBeNull();
  });
  it('leaves out its own series and anything excluded', () => {
    const sibling = listing({ id: 'sib', series_id: 's' });
    const mine = listing({ id: 'mine', series_id: 's' });
    expect(pickNearby(mine, [sibling])).toBeNull();
    expect(pickNearby(me, [elsewhere('e')], ['e'])).toBeNull();
  });
});

describe('editionTable', () => {
  it('lists newest first and marks the one shown as Next', () => {
    const rows = editionTable(
      [
        {
          id: 'f-2026',
          edition_year: 2026,
          date_status: 'confirmed',
          start_date: '2026-02-04',
          end_date: '2026-02-11',
          change_status: 'none',
        },
        {
          id: 'f-2027',
          edition_year: 2027,
          date_status: 'confirmed',
          start_date: '2027-02-04',
          end_date: '2027-02-11',
          change_status: 'none',
        },
      ],
      'f-2027',
      '2026-12-07',
    );
    expect(rows).toEqual([
      { year: 2027, dates: '4 – 11 Feb', tag: 'Next' },
      { year: 2026, dates: '4 – 11 Feb', tag: 'Past' },
    ]);
  });
  it('does not repeat "Not announced yet" for the shown edition', () => {
    const rows = editionTable(
      [
        {
          id: 'f-2027',
          edition_year: 2027,
          date_status: 'tba',
          start_date: null,
          end_date: null,
          change_status: 'none',
        },
      ],
      'f-2027',
      '2026-12-07',
    );
    expect(rows).toEqual([{ year: 2027, dates: 'Not announced yet', tag: 'Next' }]);
  });
});
