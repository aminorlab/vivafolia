import { describe, expect, it } from 'vitest';
import {
  categoryCounts,
  daysLeft,
  describeFilters,
  filtersToQuery,
  groupByMonth,
  inMonth,
  isOnNow,
  isOver,
  matches,
  metaOf,
  monthCounts,
  monthWindow,
  nextToStart,
  parseFilters,
  yearlyRows,
  type Filters,
} from '../../src/lib/country-view';
import { listing } from './listing-factory';

const NOW = new Date('2026-12-07T04:00:00Z'); // 7 Dec 2026, 12:00 in Singapore
const TODAY = '2026-12-07';
const none: Filters = { month: null, category: null, kind: null };

const xmas = listing({
  id: 'xmas',
  name: 'Xmas',
  start_date: '2026-11-17',
  end_date: '2027-01-03',
  venue_tz: 'Asia/Singapore',
  category_id: 'lights',
});
const party = listing({
  id: 'party',
  name: 'Party',
  kind: 'event',
  start_date: '2026-12-24',
  end_date: null,
  venue_tz: 'Asia/Singapore',
  category_id: 'music',
});
const artweek = listing({
  id: 'art',
  name: 'Art week',
  start_date: '2027-01-21',
  end_date: '2027-01-31',
  venue_tz: 'Asia/Singapore',
  category_id: 'cultural',
});
const concert = listing({
  id: 'concert',
  name: 'Concert',
  kind: 'event',
  start_date: '2027-02-20',
  end_date: null,
  venue_tz: 'Asia/Singapore',
  category_id: 'music',
});
const parade = listing({
  id: 'parade',
  name: 'Parade',
  start_date: null,
  end_date: null,
  date_status: 'tba',
  month_hint: 2,
  venue_tz: 'Asia/Singapore',
});
const past = listing({
  id: 'past',
  start_date: '2026-11-01',
  end_date: '2026-11-30',
  venue_tz: 'Asia/Singapore',
});
const all = [xmas, party, artweek, concert, parade];

describe('monthWindow', () => {
  it('is the next 12 months, starting with this one, rolling over the year', () => {
    const w = monthWindow(TODAY);
    expect(w).toHaveLength(12);
    expect(w[0]).toMatchObject({
      month: 12,
      year: 2026,
      label: 'Dec',
      from: '2026-12-01',
      to: '2026-12-31',
    });
    expect(w[1]).toMatchObject({ month: 1, year: 2027, from: '2027-01-01' });
    expect(w[2]).toMatchObject({ month: 2, to: '2027-02-28' });
    expect(w[11]).toMatchObject({ month: 11, year: 2027 });
  });
});

describe('inMonth and matches', () => {
  const w = monthWindow(TODAY);
  const slot = (m: number) => w.find((s) => s.month === m)!;
  it('uses an overlap test, so a long listing counts in every month it spans', () => {
    for (const m of [12, 1]) expect(inMonth(metaOf(xmas), slot(m))).toBe(true);
    expect(inMonth(metaOf(xmas), slot(2))).toBe(false);
  });
  it('counts undated listings in their usual month', () => {
    expect(inMonth(metaOf(parade), slot(2))).toBe(true);
    expect(inMonth(metaOf(parade), slot(3))).toBe(false);
  });
  it('combines month, category and kind', () => {
    const m = metaOf(party);
    expect(matches(m, { month: 12, category: 'music', kind: 'event' }, w)).toBe(true);
    expect(matches(m, { month: 12, category: 'lights', kind: null }, w)).toBe(false);
    expect(matches(m, { month: 1, category: null, kind: null }, w)).toBe(false);
    expect(matches(m, { month: null, category: null, kind: 'festival' }, w)).toBe(false);
  });
  it('counts months with the other filters applied but not the month itself', () => {
    const items = all.map(metaOf);
    expect(monthCounts(items, none, w).slice(0, 3)).toEqual([2, 2, 2]); // Dec: xmas+party; Jan: xmas+art; Feb: concert+parade
    expect(monthCounts(items, { ...none, kind: 'event' }, w).slice(0, 3)).toEqual([1, 0, 1]);
  });
  it('counts categories with the other filters applied', () => {
    const items = all.map(metaOf);
    const counts = categoryCounts(items, none, w);
    expect([counts.get('lights'), counts.get('music'), counts.get('cultural')]).toEqual([2, 2, 1]);
    const feb = categoryCounts(items, { ...none, month: 2 }, w);
    expect([feb.get('lights'), feb.get('music'), feb.get('cultural')]).toEqual([1, 1, undefined]);
  });
});

describe('what is on, and what is over', () => {
  it('knows a finished listing, at the venue', () => {
    expect(isOver(past, NOW)).toBe(true);
    expect(isOver(xmas, NOW)).toBe(false);
    expect(isOver(parade, NOW)).toBe(false); // never "over" without dates
  });
  it('is on now only for confirmed dates that include today', () => {
    expect(isOnNow(xmas, NOW)).toBe(true);
    expect(isOnNow(party, NOW)).toBe(false);
    expect(isOnNow({ ...xmas, date_status: 'expected' }, NOW)).toBe(false);
    expect(isOnNow(parade, NOW)).toBe(false);
  });
  it('follows the venue clock for "today"', () => {
    const lateInUtc = new Date('2026-12-31T18:00:00Z'); // already 1 Jan 2027 in Singapore
    expect(
      isOnNow(
        listing({ start_date: '2027-01-01', end_date: '2027-01-02', venue_tz: 'Asia/Singapore' }),
        lateInUtc,
      ),
    ).toBe(true);
    expect(
      isOnNow(
        listing({ start_date: '2027-01-01', end_date: '2027-01-02', venue_tz: 'UTC' }),
        lateInUtc,
      ),
    ).toBe(false);
  });
  it('says how long is left', () => {
    expect(daysLeft(xmas, NOW)).toBe('27 days left');
    expect(
      daysLeft(
        listing({ end_date: '2026-12-08', start_date: '2026-12-01', venue_tz: 'Asia/Singapore' }),
        NOW,
      ),
    ).toBe('Ends tomorrow');
    expect(
      daysLeft(
        listing({ end_date: '2026-12-07', start_date: '2026-12-01', venue_tz: 'Asia/Singapore' }),
        NOW,
      ),
    ).toBe('Last day');
  });
  it('finds the next to start, skipping what has begun', () => {
    expect(nextToStart(all, NOW)?.id).toBe('party');
    expect(nextToStart([xmas, parade], NOW)).toBeNull();
  });
});

describe('groupByMonth', () => {
  const groups = groupByMonth(all, TODAY);
  it('groups by start month, soonest first, undated last', () => {
    expect(groups.map((g) => g.key)).toEqual(['2026-12', '2027-01', '2027-02', 'tba']);
    expect(groups.map((g) => g.title)).toEqual([
      'December 2026',
      'January 2027',
      'February 2027',
      'Dates not announced yet',
    ]);
  });
  it('puts a listing that is already running in the current month', () => {
    expect(groups[0]!.listings.map((l) => l.id)).toEqual(['xmas', 'party']);
    expect(groups[0]).toMatchObject({ running: 1, starting: 1 });
  });
});

describe('Every year', () => {
  it('lists each series once, with its next dates, soonest first and undated last', () => {
    const rows = yearlyRows(
      [
        listing({
          id: 's1-2026',
          series_id: 's1',
          name: 'S1',
          edition_year: 2026,
          start_date: '2026-02-04',
          end_date: '2026-02-11',
          usually_text: 'Usually early February',
        }),
        listing({
          id: 's1-2027',
          series_id: 's1',
          name: 'S1',
          edition_year: 2027,
          start_date: '2027-02-04',
          end_date: '2027-02-11',
          usually_text: 'Usually early February',
          path: '/japan/s1',
        }),
        listing({
          id: 's2-2027',
          series_id: 's2',
          name: 'S2',
          edition_year: 2027,
          start_date: null,
          end_date: null,
          date_status: 'tba',
          usually_text: 'Usually July',
        }),
        listing({ id: 'oneoff' }),
      ],
      TODAY,
    );
    expect(rows.map((r) => [r.name, r.next])).toEqual([
      ['S1', '4 – 11 Feb 2027'],
      ['S2', 'Not announced yet'],
    ]);
  });
});

describe('filters in the address', () => {
  it('parses leniently and round-trips', () => {
    const f = parseFilters(new URLSearchParams('month=2&category=lights&kind=event'), [
      'lights',
      'music',
    ]);
    expect(f).toEqual({ month: 2, category: 'lights', kind: 'event' });
    expect(filtersToQuery(f)).toBe('?month=2&category=lights&kind=event');
    expect(filtersToQuery(none)).toBe('');
  });
  it('ignores anything invalid', () => {
    expect(
      parseFilters(new URLSearchParams('month=13&category=nope&kind=party'), ['lights']),
    ).toEqual(none);
    expect(parseFilters(new URLSearchParams('month=abc'), [])).toEqual(none);
  });
  it('describes what is picked', () => {
    const w = monthWindow(TODAY);
    expect(describeFilters(none, null, w)).toBe('Soonest first. Dates not announced go last.');
    expect(describeFilters({ month: 2, category: 'lights', kind: 'festival' }, 'Lights', w)).toBe(
      'Lights · February 2027 · Festivals',
    );
  });
});
