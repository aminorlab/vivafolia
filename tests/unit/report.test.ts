import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SubmissionSchema, saveSubmission } from '../../src/lib/contact/service';
import { isToken, loadReport, newToken, reportLinkFor } from '../../src/lib/report';
import { loadListingStats } from '../../src/stats/listing-stats';
import { addListing, makeLive, resetData } from './fixtures';

const NOW = new Date('2026-11-29T10:00:00Z');
const DAY = 86_400_000;

async function stat(day: string, metric: string, n: number, listing: string, country = '') {
  await env.DB.prepare(
    'INSERT INTO stats_daily (day, listing_id, metric, visitor_country, n) VALUES (?,?,?,?,?)',
  )
    .bind(day, listing, metric, country, n)
    .run();
}
const link = async (listing: string, expires: Date, token = newToken()) => {
  await env.DB.prepare(
    'INSERT INTO report_links (token, listing_id, created_by, created_at, expires_at) VALUES (?,?,?,?,?)',
  )
    .bind(token, listing, 'a@example.com', NOW.toISOString(), expires.toISOString())
    .run();
  return token;
};

// Links and messages point at listings, so they go first (resetData deletes the listings).
async function clean() {
  for (const t of [
    'submissions',
    'report_links',
    'stats_daily',
    'lead_daily',
    'search_terms',
    'listing_sources',
  ])
    await env.DB.prepare(`DELETE FROM ${t}`).run();
}
beforeEach(async () => {
  await clean();
  await resetData();
  await makeLive('sg');
});
afterEach(clean);

describe('report links', () => {
  it('makes long, URL-safe, different tokens', () => {
    const a = newToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newToken()).not.toBe(a);
    expect(isToken(a)).toBe(true);
    expect(isToken('short')).toBe(false);
    expect(isToken('../../etc/passwd/aaaaaaaaaaaaaaaaaaaa')).toBe(false);
  });

  it('lasts 30 days, and is handed out again within a day', async () => {
    await addListing({ id: 'a' });
    const first = await reportLinkFor(env.DB, 'a', 'me@example.com', NOW);
    if (typeof first === 'string') throw new Error(first);
    expect(first.expires_at).toBe(new Date(NOW.getTime() + 30 * DAY).toISOString());
    const again = await reportLinkFor(
      env.DB,
      'a',
      'me@example.com',
      new Date(NOW.getTime() + 3_600_000),
    );
    expect(again).toEqual(first);
    const later = await reportLinkFor(
      env.DB,
      'a',
      'me@example.com',
      new Date(NOW.getTime() + 2 * DAY),
    );
    if (typeof later === 'string') throw new Error(later);
    expect(later.token).not.toBe(first.token);
  });

  it('has no link for a draft, an archived listing or one that does not exist', async () => {
    await addListing({ id: 'd', status: 'draft' });
    await addListing({ id: 'z', status: 'archived' });
    expect(await reportLinkFor(env.DB, 'd', 'me@example.com', NOW)).toBe('unpublished');
    expect(await reportLinkFor(env.DB, 'z', 'me@example.com', NOW)).toBe('unpublished');
    expect(await reportLinkFor(env.DB, 'nope', 'me@example.com', NOW)).toBe('missing');
  });
});

describe('opening a report', () => {
  it('shows the listing and its last 30 days for a good link', async () => {
    await addListing({
      id: 'a',
      name: 'Lantern Night',
      official_url: 'https://www.lantern.example/info',
      start_date: '2026-12-10',
      end_date: '2026-12-12',
      claimed_at: '2026-11-01T00:00:00Z',
      claimed_by_email: 'o@lantern.example',
    });
    await env.DB.prepare(
      "INSERT INTO listing_sources (listing_id, url, domain, last_checked, is_primary) VALUES ('a','https://lantern.example','lantern.example','2026-11-27',1), ('a','https://other.example','other.example','2026-11-20',0)",
    ).run();
    await stat('2026-11-28', 'pageview', 25, 'a', 'JP');
    const token = await link('a', new Date(NOW.getTime() + 5 * DAY));
    const r = (await loadReport(env.DB, token, NOW))!;
    expect(r.name).toBe('Lantern Night');
    expect(r.claimed).toBe(true);
    expect(r.stats.views).toBe(25);
    expect(r.stats.period).toEqual({ from: '2026-10-30', to: '2026-11-28' });
    expect(r.checkedDomain).toBe('lantern.example');
    expect(r.checkedOn).toBe('2026-11-27');
    expect(r.tile).toEqual({ month: 'DEC', day: '10' });
    expect(r.facts[0]!.text).toBe('10 Dec 2026 – 12 Dec 2026');
  });

  it('is a 404 for an unknown, malformed or expired link', async () => {
    await addListing({ id: 'a' });
    const expired = await link('a', new Date(NOW.getTime() - 1000));
    expect(await loadReport(env.DB, expired, NOW)).toBeNull();
    expect(await loadReport(env.DB, newToken(), NOW)).toBeNull();
    expect(await loadReport(env.DB, 'x', NOW)).toBeNull();
    expect(await loadReport(env.DB, "' OR 1=1 --", NOW)).toBeNull();
  });

  it('is a 404 once the listing is no longer published', async () => {
    await addListing({ id: 'a' });
    const token = await link('a', new Date(NOW.getTime() + DAY));
    expect(await loadReport(env.DB, token, NOW)).not.toBeNull();
    await env.DB.prepare("UPDATE listings SET status = 'archived' WHERE id = 'a'").run();
    expect(await loadReport(env.DB, token, NOW)).toBeNull();
  });

  it('shows the same numbers as the admin card', async () => {
    await addListing({ id: 'a' });
    for (const [d, n] of [
      ['2026-11-20', 30],
      ['2026-11-25', 12],
    ] as const) {
      await stat(d, 'pageview', n, 'a', 'JP');
      await stat(d, 'impression', n * 4, 'a');
      await stat(d, 'click', 2, 'a');
    }
    const token = await link('a', new Date(NOW.getTime() + DAY));
    const report = (await loadReport(env.DB, token, NOW))!;
    expect(report.stats).toEqual((await loadListingStats(env.DB, 'a', NOW))!);
  });

  it('lists a festival’s published events with their own views and clicks, by date', async () => {
    await addListing({ id: 'fest', kind: 'festival' });
    await addListing({
      id: 'e2',
      kind: 'event',
      festival_id: 'fest',
      name: 'Late show',
      start_date: '2027-02-12',
    });
    await addListing({
      id: 'e1',
      kind: 'event',
      festival_id: 'fest',
      name: 'Early show',
      start_date: '2027-02-11',
    });
    await addListing({
      id: 'e3',
      kind: 'event',
      festival_id: 'fest',
      status: 'draft',
      name: 'Hidden',
    });
    await stat('2026-11-28', 'pageview', 310, 'e1');
    await stat('2026-11-28', 'click', 27, 'e1');
    const token = await link('fest', new Date(NOW.getTime() + DAY));
    const r = (await loadReport(env.DB, token, NOW))!;
    expect(r.events.map((e) => [e.name, e.views, e.clicks])).toEqual([
      ['Early show', 310, 27],
      ['Late show', 0, 0],
    ]);
    expect(r.events[0]!.when).toBe('11 Feb');
    const single = await link('e1', new Date(NOW.getTime() + DAY));
    expect((await loadReport(env.DB, single, NOW))!.events).toEqual([]);
  });
});

describe('a message sent from a report', () => {
  const body = (listing: string, report?: string) =>
    SubmissionSchema.parse({
      type: 'correct',
      listing_id: listing,
      message: 'The end date should be the 13th.',
      details: { wrong: ['Dates'] },
      token: 't',
      ...(report ? { report } : {}),
    });
  const save = async (listing: string, report?: string) => {
    const { token, ...rest } = body(listing, report);
    expect(token).toBe('t');
    const r = await saveSubmission(env.DB, rest as ReturnType<typeof SubmissionSchema.parse>);
    if (!r.ok) throw new Error(r.error);
    return env.DB.prepare('SELECT source, report_token FROM submissions WHERE id = ?')
      .bind(r.id)
      .first<{ source: string; report_token: string | null }>();
  };

  it('is marked as coming from the report when the link is real, current and for this listing', async () => {
    await addListing({ id: 'a' });
    await addListing({ id: 'b' });
    const good = await link('a', new Date(Date.now() + DAY));
    expect(await save('a', good)).toEqual({ source: 'report', report_token: good });
    expect(await save('a')).toEqual({ source: 'site', report_token: null });
    expect(await save('a', newToken())).toEqual({ source: 'site', report_token: null }); // made up
    expect(await save('b', good)).toEqual({ source: 'site', report_token: null }); // another listing's link
    const old = await link('a', new Date(Date.now() - DAY));
    expect(await save('a', old)).toEqual({ source: 'site', report_token: null }); // expired
  });
});
