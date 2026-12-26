import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadInsights } from '../../src/lib/admin/insights';
import {
  joinNames,
  loadPitch,
  makePitchLink,
  optionsFromQuery,
  pitchLinkOptions,
  readOptions,
} from '../../src/lib/pitch';
import { addListing, makeLive, resetData } from './fixtures';

const NOW = new Date('2026-11-29T10:00:00Z');

const stat = (day: string, metric: string, n: number, listing = '', country = '') =>
  env.DB.prepare(
    'INSERT INTO stats_daily (day, listing_id, metric, visitor_country, n) VALUES (?,?,?,?,?)',
  )
    .bind(day, listing, metric, country, n)
    .run();

beforeEach(async () => {
  await resetData();
  for (const t of ['stats_daily', 'lead_daily', 'search_daily', 'source_daily', 'pitch_links'])
    await env.DB.prepare(`DELETE FROM ${t}`).run();
});

describe('Pitch pack options', () => {
  it('falls back to the defaults for anything invalid', () => {
    expect(readOptions({ country: 'Japan', range: '7' })).toMatchObject({
      country: null,
      range: '30',
      top: true,
      kinds: true,
      noResults: false,
    });
  });

  it('reads the options form: an unticked box means off', () => {
    const o = optionsFromQuery(
      new URLSearchParams('form=1&country=jp&range=90&preparedFor=Visit+Japan&top=1'),
    );
    expect(o).toEqual({
      country: 'jp',
      preparedFor: 'Visit Japan',
      range: '90',
      top: true,
      noResults: false,
      kinds: false,
    });
    // arriving from Insights (no form marker) keeps the default blocks
    expect(optionsFromQuery(new URLSearchParams('range=365')).kinds).toBe(true);
  });

  it('names countries in a sentence', () => {
    expect(joinNames(['Japan'])).toBe('Japan');
    expect(joinNames(['Singapore', 'Malaysia', 'Japan'])).toBe('Singapore, Malaysia and Japan');
  });
});

describe('Pitch pack numbers', () => {
  it('are exactly the Insights numbers, with coverage and categories', async () => {
    await makeLive('sg', 'jp');
    await addListing({ id: 'a', country_id: 'sg' });
    await addListing({ id: 'b', country_id: 'jp', kind: 'event' });
    await stat('2026-11-28', 'visitor', 100, '', 'JP');
    await stat('2026-11-28', 'pageview', 40, 'a', 'JP');
    await stat('2026-11-28', 'pageview', 30, 'b', 'JP');
    await stat('2026-11-28', 'click', 6, 'a');
    for (const [v, n] of [
      ['lights', 6],
      ['food', 2],
    ] as const)
      await env.DB.prepare('INSERT INTO search_daily (day, kind, value, n) VALUES (?,?,?,?)')
        .bind('2026-11-20', 'category', v, n)
        .run();

    const pitch = await loadPitch(env.DB, NOW, readOptions({}));
    const insights = await loadInsights(env.DB, NOW, '30', null);
    expect(pitch.insights).toEqual(insights);
    expect(pitch.looksFor.map((l) => [l.label, l.pct])).toEqual([
      ['Lights', 75],
      ['Food', 25],
    ]);
    expect(pitch.coverage).toEqual({ countries: ['Japan', 'Singapore'], listings: 2 });
  });

  it('for one country shows only that country, and no site-wide search blocks', async () => {
    await addListing({ id: 'a', country_id: 'sg' });
    await addListing({ id: 'b', country_id: 'jp' });
    await stat('2026-11-28', 'pageview', 40, 'a', 'JP');
    await stat('2026-11-28', 'pageview', 30, 'b', 'US');
    const pitch = await loadPitch(env.DB, NOW, readOptions({ country: 'jp' }));
    expect(pitch.insights.opened.value).toBe(30);
    expect(pitch.insights.top.map((t) => t.id)).toEqual(['b']);
    expect(pitch.looksFor).toEqual([]);
    expect(pitch.insights.noResults).toBeNull();
  });
});

describe('Pitch pack links', () => {
  it('keep the options for 30 days, then stop working', async () => {
    const options = readOptions({ country: 'jp', preparedFor: 'A board', kinds: false });
    const link = await makePitchLink(env.DB, options, 'a@example.com', NOW);
    expect(link.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await pitchLinkOptions(env.DB, link.token, NOW)).toEqual(options);
    const later = new Date(NOW.getTime() + 31 * 86_400_000);
    expect(await pitchLinkOptions(env.DB, link.token, later)).toBeNull();
    expect(await pitchLinkOptions(env.DB, 'not-a-token', NOW)).toBeNull();
    expect(await pitchLinkOptions(env.DB, 'x'.repeat(43), NOW)).toBeNull();
  });
});
