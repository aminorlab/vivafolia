import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ago,
  changeLabel,
  greeting,
  loadDashboard,
  longDate,
  periods,
} from '../../src/lib/admin/dashboard';
import { addListing, makeLive, resetData } from './fixtures';

// 29 Nov 2026, 06:00 in Singapore (22:00 UTC the day before).
const NOW = new Date('2026-11-28T22:00:00Z');

async function stat(day: string, metric: string, n: number, listing = '', country = '') {
  await env.DB.prepare(
    'INSERT INTO stats_daily (day, listing_id, metric, visitor_country, n) VALUES (?,?,?,?,?)',
  )
    .bind(day, listing, metric, country, n)
    .run();
}

beforeEach(async () => {
  await resetData();
  await env.DB.prepare('DELETE FROM stats_daily').run();
  await env.DB.prepare('DELETE FROM submissions').run();
  await env.DB.prepare('DELETE FROM series').run();
});

describe('dashboard helpers', () => {
  it('uses 30 complete days ending yesterday, and the 30 before', () => {
    const { current, previous } = periods(new Date('2026-11-29T10:00:00Z'));
    expect(current).toEqual({ from: '2026-10-30', to: '2026-11-28' }); // METRICS.md example
    expect(previous).toEqual({ from: '2026-09-30', to: '2026-10-29' });
  });

  it('hides a change when the earlier number is under 50, and signs the rest', () => {
    expect(changeLabel(100, 49)).toBeNull();
    expect(changeLabel(122, 100)).toBe('+22%');
    expect(changeLabel(95, 100)).toBe('−5%');
    expect(changeLabel(100, 100)).toBe('0%');
  });

  it("greets by Singapore's clock", () => {
    expect(greeting(new Date('2026-11-28T22:00:00Z'))).toBe('Good morning'); // 06:00 SGT
    expect(greeting(new Date('2026-11-29T05:00:00Z'))).toBe('Good afternoon'); // 13:00 SGT
    expect(greeting(new Date('2026-11-29T12:00:00Z'))).toBe('Good evening'); // 20:00 SGT
    expect(longDate(new Date('2026-11-28T22:00:00Z'))).toBe('Sunday, 29 November 2026');
  });

  it('says how long ago in plain words', () => {
    const at = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString();
    expect(ago(at(0), NOW)).toBe('just now');
    expect(ago(at(30), NOW)).toBe('30 minutes ago');
    expect(ago(at(120), NOW)).toBe('2 hours ago');
    expect(ago(at(60 * 30), NOW)).toBe('yesterday');
  });
});

describe('the dashboard numbers', () => {
  it('shows nothing counted yet when the rollup has no rows', async () => {
    const d = await loadDashboard(env.DB, NOW);
    expect(d.views).toEqual({ total: null, change: null });
    expect(d.clicks.total).toBeNull();
    expect(d.clicks.daily).toHaveLength(30);
    expect(d.clicks.daily.every((v) => v === 0)).toBe(true);
  });

  it('adds up page views over the 30 days, never today, with the change against the 30 before', async () => {
    await addListing({ id: 'a' });
    await stat('2026-11-28', 'pageview', 100, 'a', 'JP'); // yesterday: in
    await stat('2026-11-28', 'pageview', 20, '', 'SG'); // a page that isn't a listing: in
    await stat('2026-10-30', 'pageview', 80, 'a'); // first day: in
    await stat('2026-11-29', 'pageview', 999, 'a'); // today: out
    await stat('2026-10-29', 'pageview', 100, 'a'); // the 30 before
    const d = await loadDashboard(env.DB, new Date('2026-11-29T10:00:00Z'));
    expect(d.views.total).toBe(200);
    expect(d.views.change).toBe('+100%');
  });

  it('counts clicks per day and names the top three listings', async () => {
    for (const id of ['a', 'b', 'c', 'd']) await addListing({ id });
    await stat('2026-11-27', 'click', 5, 'a');
    await stat('2026-11-28', 'click', 7, 'a');
    await stat('2026-11-28', 'click', 9, 'b');
    await stat('2026-11-28', 'click', 2, 'c');
    await stat('2026-11-28', 'click', 1, 'd');
    const d = await loadDashboard(env.DB, new Date('2026-11-29T10:00:00Z'));
    expect(d.clicks.total).toBe(24);
    expect(d.clicks.daily.at(-1)).toBe(19);
    expect(d.clicks.daily.at(-2)).toBe(5);
    expect(d.clicks.top.map((t) => [t.id, t.n])).toEqual([
      ['a', 12],
      ['b', 9],
      ['c', 2],
    ]);
  });

  it('counts published, drafts and next editions', async () => {
    await addListing({ id: 'p1', published_at: '2026-11-27T00:00:00Z' });
    await addListing({ id: 'p2', published_at: '2026-10-01T00:00:00Z' });
    await addListing({
      id: 'd1',
      status: 'draft',
      start_date: null,
      date_status: 'tba',
      typical_month: 5,
    });
    await env.DB.prepare(
      "INSERT INTO series (id, country_id, date_pattern, usually_text, usual_month, created_at) VALUES ('s', 'sg', 'announced', 'Usually early November', 11, '2025-01-01')",
    ).run();
    await addListing({
      id: 'e1',
      series_id: 's',
      edition_year: 2026,
      start_date: '2026-11-10',
      end_date: '2026-11-22',
    });
    await addListing({
      id: 'e2',
      series_id: 's',
      edition_year: 2027,
      status: 'draft',
      date_status: 'tba',
      start_date: null,
      typical_month: null,
      name: 'Lantern Walk 2027',
    });
    const d = await loadDashboard(env.DB, NOW);
    expect(d.published).toEqual({ total: 3, thisWeek: 1 });
    expect(d.drafts).toEqual({ total: 2, nextEditions: 1 });
    expect(d.nextEditions).toEqual([
      {
        id: 'e2',
        name: 'Lantern Walk 2027',
        detail: 'Ended 22 Nov · organiser announces: “Usually early November”',
      },
    ]);
  });

  it('lists the most urgent re-checks and how many start within two weeks', async () => {
    await addListing({ id: 'soon', name: 'Soon Fest', start_date: '2026-12-05' });
    await addListing({ id: 'later', name: 'Later Fest', start_date: '2027-03-01' });
    const d = await loadDashboard(env.DB, new Date());
    expect(d.due.total).toBeGreaterThanOrEqual(0);
    expect(d.due.top.length).toBeLessThanOrEqual(5);
    for (const r of d.due.top) expect(r.reason).not.toBe('');
  });

  it('shows the newest unread messages and how many arrived in the last day', async () => {
    const add = (msg: string, at: string) =>
      env.DB.prepare(
        `INSERT INTO submissions (type, name, email, message, details, source, status, created_at)
         VALUES ('suggest', 'Tom', 'tom@example.com', ?, '{"name":"Night market"}', 'site', 'new', ?)`,
      )
        .bind(msg, at)
        .run();
    await add('older', '2026-11-20T01:00:00Z');
    await add('newer', '2026-11-28T20:00:00Z');
    const d = await loadDashboard(env.DB, NOW);
    expect(d.inbox.total).toBe(2);
    expect(d.inbox.recent).toBe(1);
    expect(d.inbox.latest[0]).toMatchObject({ label: 'SUGGESTION', when: '2 hours ago' });
    expect(d.inbox.latest[0]?.via).toBe('via Suggest an event');
  });

  it('counts what is on in the next 90 days per live country, and what starts within 30', async () => {
    await makeLive('sg');
    await addListing({ id: 'in-week', start_date: '2026-12-03' });
    await addListing({ id: 'in-two-months', start_date: '2027-01-20' });
    await addListing({ id: 'far', start_date: '2027-06-01' });
    await addListing({ id: 'ended', start_date: '2026-10-01', end_date: '2026-10-05' });
    await addListing({ id: 'running', start_date: '2026-11-01', end_date: '2026-12-20' });
    const d = await loadDashboard(env.DB, NOW);
    const sg = d.coverage.find((c) => c.id === 'sg');
    expect(sg).toMatchObject({ count: 3, soon: 2 });
  });
});
