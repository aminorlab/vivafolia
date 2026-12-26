import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  comparisonMonth,
  daysOn,
  loadListingStats,
  medianLead,
  ordinal,
  shares,
} from '../../src/stats/listing-stats';
import { addListing, makeLive, resetData } from './fixtures';

// 29 Nov 2026: the report covers 30 Oct to 28 Nov.
const NOW = new Date('2026-11-29T10:00:00Z');

async function stat(day: string, metric: string, n: number, listing: string, country = '') {
  await env.DB.prepare(
    'INSERT INTO stats_daily (day, listing_id, metric, visitor_country, n) VALUES (?,?,?,?,?)',
  )
    .bind(day, listing, metric, country, n)
    .run();
}
const lead = (day: string, listing: string, days: number, n: number) =>
  env.DB.prepare('INSERT INTO lead_daily (day, listing_id, lead_days, n) VALUES (?,?,?,?)')
    .bind(day, listing, days, n)
    .run();

beforeEach(async () => {
  await resetData();
  for (const t of ['stats_daily', 'lead_daily', 'search_terms'])
    await env.DB.prepare(`DELETE FROM ${t}`).run();
  await env.DB.prepare('DELETE FROM series').run();
});

describe('rounding and wording', () => {
  it('always adds up to exactly 100 (largest remainder)', () => {
    expect(shares([1, 1, 1])).toEqual([34, 33, 33]);
    expect(shares([50, 25, 25])).toEqual([50, 25, 25]);
    expect(shares([0, 0])).toEqual([0, 0]);
    for (let i = 0; i < 200; i++) {
      const counts = Array.from({ length: 1 + (i % 6) }, (_, k) => ((i * 7 + k * 13) % 41) + 1);
      expect(shares(counts).reduce((a, b) => a + b, 0)).toBe(100);
    }
  });

  it('writes ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ordinal)).toEqual([
      '1st',
      '2nd',
      '3rd',
      '4th',
      '11th',
      '12th',
      '13th',
      '21st',
      '22nd',
      '101st',
      '111th',
    ]);
  });

  it('takes the weighted median, the lower one when it falls between two', () => {
    expect(
      medianLead([
        { lead_days: 12, n: 30 },
        { lead_days: 0, n: 15 },
      ]),
    ).toBe(12);
    expect(
      medianLead([
        { lead_days: 3, n: 2 },
        { lead_days: 9, n: 2 },
      ]),
    ).toBe(3);
    expect(medianLead([])).toBeNull();
  });
});

describe('the comparison month', () => {
  const xmas = {
    date_status: 'confirmed',
    start_date: '2026-11-17',
    end_date: '2027-01-03',
    recurrence: null,
  };

  it('is December for a listing running 17 Nov to 3 Jan, reported on 29 Nov', () => {
    // The report's last day is 28 Nov: the next 60 days hold 2 days of November and 31 of December.
    expect(comparisonMonth(xmas, '2026-11-28')).toBe('2026-12');
  });

  it('has none when nothing falls in the next 60 days, or the dates are unknown', () => {
    expect(
      comparisonMonth({ ...xmas, start_date: '2027-06-01', end_date: null }, '2026-11-28'),
    ).toBeNull();
    expect(comparisonMonth({ ...xmas, date_status: 'tba' }, '2026-11-28')).toBeNull();
  });

  it('counts a weekly repeat by its repeat days', () => {
    const weekly = {
      date_status: 'confirmed',
      start_date: '2026-11-01',
      end_date: null,
      recurrence: 'FREQ=WEEKLY;BYDAY=FR',
    };
    expect(daysOn(weekly, '2026-12-01', '2026-12-31')).toBe(4); // four Fridays in December 2026
    expect(comparisonMonth(weekly, '2026-11-28')).toBe('2026-12');
  });

  it('prefers the earlier month when two tie', () => {
    const l = {
      date_status: 'confirmed',
      start_date: '2026-12-29',
      end_date: '2027-01-04',
      recurrence: null,
    };
    // 3 days in December, 4 in January: January wins on days.
    expect(comparisonMonth(l, '2026-11-28')).toBe('2027-01');
    expect(comparisonMonth({ ...l, end_date: '2027-01-03' }, '2026-11-28')).toBe('2026-12'); // 3 and 3
  });
});

describe('a listing’s numbers', () => {
  it('adds up seen, page views and clicks over the 30 days only, and gives the click rate from 100 seen', async () => {
    await addListing({ id: 'a', official_url: 'https://www.example.org/x' });
    await stat('2026-11-28', 'impression', 150, 'a');
    await stat('2026-11-28', 'pageview', 30, 'a', 'JP');
    await stat('2026-11-27', 'click', 3, 'a');
    await stat('2026-11-29', 'pageview', 500, 'a'); // today: out
    await stat('2026-10-29', 'pageview', 500, 'a'); // the day before the period: out
    const s = (await loadListingStats(env.DB, 'a', NOW))!;
    expect([s.seen, s.views, s.clicks]).toEqual([150, 30, 3]);
    expect(s.clickRate).toBe('2.0%');
    expect(s.domain).toBe('example.org');
    expect(s.period).toEqual({ from: '2026-10-30', to: '2026-11-28' });
    expect(s.daily).toHaveLength(30);
  });

  it('hides the click rate under 100 times seen, and has no peak without views', async () => {
    await addListing({ id: 'a' });
    await stat('2026-11-28', 'impression', 99, 'a');
    await stat('2026-11-28', 'click', 5, 'a');
    const s = (await loadListingStats(env.DB, 'a', NOW))!;
    expect(s.clickRate).toBeNull();
    expect(s.peak).toBeNull();
  });

  it('finds the busiest day, the earlier one when tied', async () => {
    await addListing({ id: 'a' });
    await stat('2026-11-20', 'pageview', 9, 'a');
    await stat('2026-11-25', 'pageview', 9, 'a');
    await stat('2026-11-22', 'pageview', 4, 'a');
    expect((await loadListingStats(env.DB, 'a', NOW))!.peak).toEqual({ day: '2026-11-20', n: 9 });
  });

  it('hides the audience under 20 page views', async () => {
    await addListing({ id: 'a' });
    await stat('2026-11-28', 'pageview', 19, 'a', 'JP');
    expect((await loadListingStats(env.DB, 'a', NOW))!.audience).toBeNull();
    await stat('2026-11-27', 'pageview', 1, 'a', 'JP');
    expect((await loadListingStats(env.DB, 'a', NOW))!.audience).not.toBeNull();
  });

  it('works out from abroad and the countries, folding small ones into Other and adding to 100', async () => {
    await addListing({ id: 'a', country_id: 'sg' });
    await stat('2026-11-28', 'pageview', 38, 'a', 'SG');
    await stat('2026-11-28', 'pageview', 16, 'a', 'AU');
    await stat('2026-11-28', 'pageview', 14, 'a', 'MY');
    await stat('2026-11-28', 'pageview', 9, 'a', 'ID');
    await stat('2026-11-28', 'pageview', 7, 'a', 'NZ');
    await stat('2026-11-28', 'pageview', 2, 'a', 'FR'); // under 3: Other
    await stat('2026-11-28', 'pageview', 2, 'a', 'DE'); // under 3: Other
    await stat('2026-11-28', 'pageview', 50, 'a', ''); // unknown: left out of every percentage
    const a = (await loadListingStats(env.DB, 'a', NOW))!.audience!;
    // known = 88, abroad = 50 → 57%
    expect(a.abroad).toBe(57);
    expect(a.countries.map((c) => c.name)).toEqual([
      'Singapore',
      'Australia',
      'Malaysia',
      'Indonesia',
      'Other',
    ]);
    expect(a.countries.reduce((t, c) => t + c.pct, 0)).toBe(100);
    expect(a.countries.at(-1)).toMatchObject({ name: 'Other', folded: 3 }); // New Zealand, France, Germany
    expect(a.countries[0]!.width).toBe(100);
  });

  it('gives the median lead time and words nothing when there is none', async () => {
    await addListing({ id: 'a' });
    await stat('2026-11-28', 'pageview', 30, 'a', 'JP');
    expect((await loadListingStats(env.DB, 'a', NOW))!.audience!.median).toBeNull();
    await lead('2026-11-28', 'a', 19, 20);
    await lead('2026-11-28', 'a', 2, 5);
    expect((await loadListingStats(env.DB, 'a', NOW))!.audience!.median).toBe(19);
  });

  it('shows search phrases only when two or more have at least 2 clicks', async () => {
    await addListing({ id: 'a' });
    const term = (week: string, q: string, c: number) =>
      env.DB.prepare('INSERT INTO search_terms (listing_id, week, query, clicks) VALUES (?,?,?,?)')
        .bind('a', week, q, c)
        .run();
    await term('2026-11-23', 'orchard road christmas', 5);
    await term('2026-11-23', 'rare one', 1);
    expect((await loadListingStats(env.DB, 'a', NOW))!.searches).toBeNull();
    await term('2026-11-16', 'street party singapore', 3);
    expect((await loadListingStats(env.DB, 'a', NOW))!.searches).toEqual([
      'orchard road christmas',
      'street party singapore',
    ]);
  });

  it('adds a festival’s events to its total, and only for festivals', async () => {
    await addListing({ id: 'fest', kind: 'festival' });
    await addListing({ id: 'ev1', kind: 'event', festival_id: 'fest' });
    await addListing({ id: 'ev2', kind: 'event', festival_id: 'fest', status: 'draft' });
    await stat('2026-11-28', 'pageview', 100, 'fest');
    await stat('2026-11-28', 'pageview', 50, 'ev1');
    await stat('2026-11-28', 'pageview', 7, 'ev2'); // a draft event isn't counted
    expect((await loadListingStats(env.DB, 'fest', NOW))!.withEvents).toEqual({
      events: 1,
      views: 150,
    });
    expect((await loadListingStats(env.DB, 'ev1', NOW))!.withEvents).toBeNull();
  });

  it('ranks among the same country’s listings in the comparison month, hiding it under five', async () => {
    await makeLive('sg');
    for (let i = 1; i <= 6; i++) {
      await addListing({ id: `l${i}`, start_date: '2026-12-10', end_date: '2026-12-12' });
      await stat('2026-11-28', 'pageview', i * 10, `l${i}`);
    }
    await addListing({ id: 'other-month', start_date: '2027-05-01' }); // not on in December: not in the group
    await stat('2026-11-28', 'pageview', 1000, 'other-month');
    const third = (await loadListingStats(env.DB, 'l4', NOW))!;
    expect(third.ranking).toBe('Ranks 3rd of 6 Singapore listings in December');
    expect((await loadListingStats(env.DB, 'l6', NOW))!.ranking).toBe(
      'Ranks 1st of 6 Singapore listings in December',
    );
    expect((await loadListingStats(env.DB, 'other-month', NOW))!.ranking).toBeNull();

    await env.DB.prepare("DELETE FROM listings WHERE id IN ('l1','l2')").run();
    expect((await loadListingStats(env.DB, 'l4', NOW))!.ranking).toBeNull(); // 4 listings left
  });

  it('shares a rank when views tie', async () => {
    for (let i = 1; i <= 5; i++) {
      await addListing({ id: `t${i}`, start_date: '2026-12-10' });
      await stat('2026-11-28', 'pageview', i <= 2 ? 50 : 10, `t${i}`);
    }
    expect((await loadListingStats(env.DB, 't1', NOW))!.ranking).toContain('Ranks 1st of 5');
    expect((await loadListingStats(env.DB, 't2', NOW))!.ranking).toContain('Ranks 1st of 5');
    expect((await loadListingStats(env.DB, 't3', NOW))!.ranking).toContain('Ranks 3rd of 5');
  });

  it('is null for a listing that does not exist', async () => {
    expect(await loadListingStats(env.DB, 'nope', NOW)).toBeNull();
  });
});

describe('what only the report adds', () => {
  it('splits how far ahead they look into four steps that add to 100', async () => {
    await addListing({ id: 'a' });
    await stat('2026-11-28', 'pageview', 40, 'a', 'JP');
    await lead('2026-11-28', 'a', 0, 10);
    await lead('2026-11-28', 'a', 7, 10);
    await lead('2026-11-28', 'a', 20, 15);
    await lead('2026-11-28', 'a', 60, 4);
    await lead('2026-11-28', 'a', 200, 1);
    const a = (await loadListingStats(env.DB, 'a', NOW))!.audience!;
    expect(a.buckets.map((b) => b.label)).toEqual([
      'On now / this week',
      '1–4 weeks',
      '1–3 months',
      '3+ months',
    ]);
    expect(a.buckets.map((b) => b.pct)).toEqual([50, 38, 10, 2]);
    expect(a.buckets.reduce((t, b) => t + b.pct, 0)).toBe(100);
  });

  it('says most travellers plan ahead only when under half look in the last week', async () => {
    await addListing({ id: 'a' });
    await stat('2026-11-28', 'pageview', 40, 'a', 'JP');
    await lead('2026-11-28', 'a', 3, 10);
    await lead('2026-11-28', 'a', 20, 30);
    expect((await loadListingStats(env.DB, 'a', NOW))!.audience!.planning).toBe(true); // 25% in the last week
    await lead('2026-11-28', 'a', 1, 60);
    expect((await loadListingStats(env.DB, 'a', NOW))!.audience!.planning).toBe(false); // 70%
  });

  it('words the ranking for the report: "the most viewed" for first, "Ranks Kth" otherwise', async () => {
    for (let i = 1; i <= 5; i++) {
      await addListing({ id: `r${i}`, start_date: '2026-12-10' });
      await stat('2026-11-28', 'pageview', i * 10, `r${i}`);
    }
    const first = (await loadListingStats(env.DB, 'r5', NOW))!;
    expect(first.rankingReport).toBe('The most viewed of 5 Singapore listings in December.');
    expect(first.ranking).toBe('Ranks 1st of 5 Singapore listings in December');
    expect((await loadListingStats(env.DB, 'r2', NOW))!.rankingReport).toBe(
      'Ranks 4th of 5 Singapore listings in December.',
    );
  });

  it('gives the date the Google data runs to', async () => {
    await addListing({ id: 'a' });
    const term = (week: string, q: string, c: number) =>
      env.DB.prepare('INSERT INTO search_terms (listing_id, week, query, clicks) VALUES (?,?,?,?)')
        .bind('a', week, q, c)
        .run();
    await term('2026-11-16', 'one', 3);
    await term('2026-11-23', 'two', 3);
    expect((await loadListingStats(env.DB, 'a', NOW))!.searchesUpTo).toBe('2026-11-29');
  });
});
