import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { classifyVisit, readSource } from '../../src/lib/sources';
import { isBot } from '../../src/stats/bots';
import { recordEvent } from '../../src/stats/event';
import { leadDays, type LeadListing } from '../../src/stats/lead';
import wranglerToml from '../../wrangler.toml?raw';
import { addListing, resetData } from './fixtures';

const CHROME =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

describe('who is a robot', () => {
  it('counts an ordinary browser and drops crawlers, scripts and requests with no user agent', () => {
    expect(isBot(CHROME)).toBe(false);
    expect(isBot('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1')).toBe(
      false,
    );
    expect(isBot('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)')).toBe(
      true,
    );
    expect(isBot('python-requests/2.31')).toBe(true);
    expect(isBot('curl/8.4.0')).toBe(true);
    expect(isBot('Mozilla/5.0 HeadlessChrome/130.0')).toBe(true);
    expect(isBot('')).toBe(true);
    expect(isBot(null)).toBe(true);
  });

  it("trusts Cloudflare's bot facts where they exist", () => {
    expect(isBot(CHROME, { verifiedBot: true })).toBe(true);
    expect(isBot(CHROME, { score: 12 })).toBe(true);
    expect(isBot(CHROME, { score: 30 })).toBe(false);
    expect(isBot(CHROME, { score: 0 })).toBe(false); // 0 means "not scored"
  });
});

describe('where a visit came from', () => {
  const base = { ownHost: 'vivafolia.com', path: '/' };

  it('puts a chatgpt.com tag with the AI assistants', () => {
    const v = classifyVisit({ ...base, referrer: '', utmSource: 'chatgpt.com' });
    expect(v).toMatchObject({ g: 'ai', s: 'chatgpt' });
  });

  it('puts gemini.google.com with the AI assistants, not Search', () => {
    expect(classifyVisit({ ...base, referrer: 'https://gemini.google.com/app' })).toMatchObject({
      g: 'ai',
      s: 'gemini',
    });
  });

  it('puts www.google.co.jp with Search', () => {
    expect(classifyVisit({ ...base, referrer: 'https://www.google.co.jp/' })).toMatchObject({
      g: 'search',
      s: 'google',
    });
  });

  it('keeps our own tagged links, with their campaign', () => {
    expect(
      classifyVisit({
        ...base,
        referrer: '',
        utmSource: 'instagram-bio',
        utmCampaign: 'dec',
        path: '/singapore',
      }),
    ).toEqual({ g: 'own', s: 'instagram-bio', c: 'dec', l: '/singapore' });
  });

  it('knows social sites and names any other site by its domain', () => {
    expect(classifyVisit({ ...base, referrer: 'https://l.facebook.com/l.php?u=x' }).g).toBe(
      'social',
    );
    expect(
      classifyVisit({ ...base, referrer: 'https://www.visitsingapore.com/events' }),
    ).toMatchObject({ g: 'other', s: 'visitsingapore.com' });
  });

  it('says unknown when there is no referrer and no tag, and when the referrer is ourselves', () => {
    expect(classifyVisit({ ...base, referrer: '' }).g).toBe('unknown');
    expect(classifyVisit({ ...base, referrer: 'https://www.vivafolia.com/japan' }).g).toBe(
      'unknown',
    );
  });

  it('only accepts a tidy answer from the browser', () => {
    expect(readSource({ g: 'hacker', s: 'x' }).g).toBe('unknown');
    expect(readSource({ g: 'search', s: ' GOOGLE ', c: '', l: '/a?b=1' })).toEqual({
      g: 'search',
      s: 'google',
      c: '',
      l: '/a',
    });
    expect(readSource('nope').g).toBe('unknown');
  });
});

describe('lead days', () => {
  const sg = (o: Partial<LeadListing>): LeadListing => ({
    date_status: 'confirmed',
    change_status: 'none',
    start_date: '2027-03-10',
    end_date: null,
    recurrence: null,
    tz: 'Asia/Singapore',
    ...o,
  });
  const noon = new Date('2027-03-01T04:00:00Z');

  it('counts whole days to the start', () => {
    expect(leadDays(sg({}), noon)).toBe(9);
  });

  it('gives 0 for something that is on now', () => {
    expect(leadDays(sg({ start_date: '2027-02-20', end_date: '2027-03-15' }), noon)).toBe(0);
    expect(leadDays(sg({ start_date: '2027-03-01' }), noon)).toBe(0);
  });

  it('gives the days to the next turn of a weekly repeat', () => {
    // 1 March 2027 is a Monday: the next Friday is 4 days on.
    expect(leadDays(sg({ start_date: null, recurrence: 'FREQ=WEEKLY;BYDAY=FR,SA' }), noon)).toBe(4);
    expect(leadDays(sg({ start_date: null, recurrence: 'FREQ=WEEKLY;BYDAY=MO' }), noon)).toBe(0);
  });

  it('has no lead time for TBA, cancelled, undated or finished listings', () => {
    expect(leadDays(sg({ date_status: 'tba' }), noon)).toBe(-1);
    expect(leadDays(sg({ change_status: 'cancelled' }), noon)).toBe(-1);
    expect(leadDays(sg({ start_date: null }), noon)).toBe(-1);
    expect(leadDays(sg({ start_date: '2027-02-01', end_date: '2027-02-05' }), noon)).toBe(-1);
  });

  it('counts an expected date as if confirmed, and a postponed one from its new date', () => {
    expect(leadDays(sg({ date_status: 'expected' }), noon)).toBe(9);
    expect(leadDays(sg({ change_status: 'postponed', start_date: '2027-05-01' }), noon)).toBe(61);
  });

  it('stops at a year', () => {
    expect(leadDays(sg({ start_date: '2029-01-01' }), noon)).toBe(365);
  });

  it("uses the listing's own time zone for today", () => {
    // 23:30 UTC on the 28th is already the 29th in Singapore (and still the 28th in London).
    const late = new Date('2027-02-28T23:30:00Z');
    expect(leadDays(sg({ start_date: '2027-03-01' }), late)).toBe(0);
    expect(leadDays(sg({ start_date: '2027-03-01', tz: 'Europe/London' }), late)).toBe(1);
  });
});

describe('POST /api/e', () => {
  const points: AnalyticsEngineDataPoint[] = [];
  const stats = { writeDataPoint: (p: AnalyticsEngineDataPoint) => void points.push(p) };
  const NOW = new Date('2027-02-01T04:00:00Z');

  function send(body: unknown, init: { headers?: Record<string, string>; country?: string } = {}) {
    const request = new Request('https://vivafolia.com/api/e', {
      method: 'POST',
      headers: { 'User-Agent': CHROME, ...init.headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
      cf: { country: init.country ?? 'JP' },
    });
    return recordEvent(
      { request, db: env.DB, stats: stats as unknown as AnalyticsEngineDataset, now: NOW },
      typeof body === 'string' ? body : JSON.stringify(body),
    );
  }

  beforeEach(async () => {
    points.length = 0;
    await resetData();
    await addListing({ id: 'lantern-night', start_date: '2027-02-10' });
    await addListing({ id: 'draft-one', status: 'draft' });
    await addListing({ id: 'old-one', status: 'archived' });
  });

  it('writes one data point with the country and the lead days', async () => {
    const v = await send({
      t: 'pageview',
      listing_id: 'lantern-night',
      p: '/singapore/lantern-night?x=1',
      src: { g: 'search', s: 'google', c: '', l: '/singapore' },
    });
    expect(v).toEqual({ kept: true });
    expect(points).toEqual([
      {
        indexes: ['lantern-night'],
        blobs: [
          'pageview',
          'lantern-night',
          'JP',
          '',
          '/singapore/lantern-night',
          'search',
          'google',
          '',
          '/singapore',
        ],
        doubles: [9],
      },
    ]);
  });

  it('files a page that is not a listing under "site" with no lead time', async () => {
    await send({ t: 'pageview', p: '/' });
    expect(points[0]?.indexes).toEqual(['site']);
    expect(points[0]?.doubles).toEqual([-1]);
    expect(points[0]?.blobs?.[1]).toBe('');
  });

  it('writes an unknown or Tor country as blank', async () => {
    await send({ t: 'visitor' }, { country: 'XX' });
    await send({ t: 'visitor' }, { country: 'T1' });
    expect(points.map((p) => p.blobs?.[2])).toEqual(['', '']);
  });

  it('counts only published listings', async () => {
    for (const id of ['draft-one', 'old-one', 'nothing-here']) {
      expect(await send({ t: 'click', listing_id: id })).toEqual({
        kept: false,
        reason: 'unpublished',
      });
    }
    expect(points).toHaveLength(0);
  });

  it('drops a signed-in team member, a prefetch and a robot, writing nothing', async () => {
    expect(
      await send({ t: 'visitor' }, { headers: { Cookie: 'a=1; CF_Authorization=abc' } }),
    ).toEqual({ kept: false, reason: 'team' });
    expect(await send({ t: 'visitor' }, { headers: { 'Sec-Purpose': 'prefetch' } })).toEqual({
      kept: false,
      reason: 'prefetch',
    });
    expect(await send({ t: 'visitor' }, { headers: { Purpose: 'prefetch' } })).toEqual({
      kept: false,
      reason: 'prefetch',
    });
    expect(await send({ t: 'visitor' }, { headers: { 'User-Agent': 'Googlebot/2.1' } })).toEqual({
      kept: false,
      reason: 'bot',
    });
    expect(points).toHaveLength(0);
  });

  it('refuses what is not an event', async () => {
    for (const bad of [
      'not json',
      '[]',
      { t: 'nonsense' },
      { t: 'click' }, // a click needs a listing
      { t: 'tab', value: 'elsewhere' },
      { t: 'month' },
      'x'.repeat(5000),
    ]) {
      expect(await send(bad)).toEqual({ kept: false, reason: 'malformed' });
    }
    expect(points).toHaveLength(0);
  });

  it('lowercases and trims finder values to 60 characters', async () => {
    await send({ t: 'no_results', value: `  ${'Sapporo '.repeat(20)}` });
    await send({ t: 'tab', value: 'Where' });
    expect(points[0]?.blobs?.[3]).toHaveLength(60);
    expect(points[0]?.blobs?.[3]).toMatch(/^sapporo sapporo/);
    expect(points[1]?.blobs?.[3]).toBe('where');
  });

  it('stores nothing about the person', async () => {
    await send(
      { t: 'visitor', ip: '203.0.113.9', ua: 'x' },
      { headers: { 'CF-Connecting-IP': '203.0.113.9' } },
    );
    const written = JSON.stringify(points);
    expect(written).not.toContain('203.0.113.9');
    expect(written).not.toContain('Mozilla');
  });
});

describe('counting the team on staging (COUNT_TEAM)', () => {
  const points: AnalyticsEngineDataPoint[] = [];
  const stats = {
    writeDataPoint: (p: AnalyticsEngineDataPoint) => void points.push(p),
  } as unknown as AnalyticsEngineDataset;
  const run = (countTeam: boolean | undefined, headers: Record<string, string>) =>
    recordEvent(
      {
        request: new Request('https://staging.example/api/e', {
          method: 'POST',
          headers: { 'User-Agent': CHROME, Cookie: 'CF_Authorization=abc', ...headers },
        }),
        db: env.DB,
        stats,
        countTeam,
      },
      JSON.stringify({ t: 'visitor' }),
    );

  beforeEach(() => void (points.length = 0));

  it('drops a signed-in visit unless the staging setting is on', async () => {
    expect(await run(undefined, {})).toEqual({ kept: false, reason: 'team' });
    expect(await run(false, {})).toEqual({ kept: false, reason: 'team' });
    expect(points).toHaveLength(0);
    expect(await run(true, {})).toEqual({ kept: true });
    expect(points).toHaveLength(1);
  });

  it('still drops robots and prefetches when the setting is on', async () => {
    expect(await run(true, { 'User-Agent': 'Googlebot/2.1' })).toEqual({
      kept: false,
      reason: 'bot',
    });
    expect(await run(true, { 'Sec-Purpose': 'prefetch' })).toEqual({
      kept: false,
      reason: 'prefetch',
    });
    expect(points).toHaveLength(0);
  });

  it('is on in staging’s config and nowhere else, above all not in production', () => {
    // Which table each COUNT_TEAM line sits under in wrangler.toml.
    let section = '';
    const found: { section: string; line: string }[] = [];
    for (const raw of wranglerToml.split(/\r?\n/)) {
      const line = raw.trim();
      if (line.startsWith('#')) continue;
      const head = line.match(/^\[+([^\]]+)\]+$/);
      if (head) section = head[1]!;
      else if (/^COUNT_TEAM\b/.test(line)) found.push({ section, line });
    }
    expect(found).toEqual([{ section: 'env.staging.vars', line: 'COUNT_TEAM = "true"' }]);
  });
});
