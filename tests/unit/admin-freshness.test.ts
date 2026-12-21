// Re-check rules (ADMIN.md §4): the reasons, the count, "Checked today", and the table's filter and Freshness column.
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  bannerDetail,
  bannerTitle,
  checkedLabel,
  dueCount,
  markChecked,
  readFreshness,
} from '../../src/lib/admin/freshness';
import {
  dueInView,
  parseTableQuery,
  queryListings,
  type TableQuery,
} from '../../src/lib/admin/listings-table';
import { addListing, resetData } from './fixtures';

/** A date offset from today, as the database's date('now') sees it (UTC). */
function day(offset: number): string {
  return new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
}

async function addSource(id: string, checkedDaysAgo: number | null, primary = true) {
  await env.DB.prepare(
    'INSERT INTO listing_sources (listing_id, url, domain, last_checked, is_primary) VALUES (?, ?, ?, ?, ?)',
  )
    .bind(
      id,
      `https://example.com/${id}`,
      'example.com',
      checkedDaysAgo === null ? null : day(-checkedDaysAgo),
      primary ? 1 : 0,
    )
    .run();
}

async function reason(id: string): Promise<string | null> {
  return (await readFreshness(env.DB, id))?.reason ?? null;
}

beforeEach(async () => {
  await resetData();
});

describe('the re-check rules', () => {
  it('flags a listing nobody has checked', async () => {
    await addListing({ id: 'a' });
    expect(await reason('a')).toBe('Not checked yet');
    await addSource('a', null);
    expect(await reason('a')).toBe('Not checked yet');
  });

  it('flags a primary source older than 30 days, and not one of 30', async () => {
    await addListing({ id: 'old', start_date: day(200) });
    await addSource('old', 31);
    await addListing({ id: 'edge', start_date: day(200) });
    await addSource('edge', 30);
    expect(await reason('old')).toBe('Source older than 30 days');
    expect(await reason('edge')).toBeNull();
  });

  it('flags one that starts within 42 days and was not checked in the last 7', async () => {
    await addListing({ id: 'soon', start_date: day(26) });
    await addSource('soon', 12);
    await addListing({ id: 'recent', start_date: day(26) });
    await addSource('recent', 7);
    await addListing({ id: 'later', start_date: day(60) });
    await addSource('later', 20);
    await addListing({ id: 'started', start_date: day(-3) });
    await addSource('started', 20);
    expect(await reason('soon')).toBe('Starts in 26 days');
    expect(await reason('recent')).toBeNull();
    expect(await reason('later')).toBeNull();
    expect(await reason('started')).toBeNull();
  });

  it('flags expected dates within 90 days that were not checked in the last 14', async () => {
    await addListing({ id: 'exp', date_status: 'expected', start_date: day(60) });
    await addSource('exp', 20);
    await addListing({ id: 'exp-ok', date_status: 'expected', start_date: day(60) });
    await addSource('exp-ok', 14);
    await addListing({ id: 'exp-far', date_status: 'expected', start_date: day(120) });
    await addSource('exp-far', 25);
    expect(await reason('exp')).toBe('Expected dates — confirm');
    expect(await reason('exp-ok')).toBeNull();
    expect(await reason('exp-far')).toBeNull();
  });

  it('flags dates not announced when the usual month is within 90 days', async () => {
    const month = Number(day(0).slice(5, 7));
    const faraway = ((month + 5) % 12) + 1;
    await addListing({
      id: 'tba',
      date_status: 'tba',
      start_date: null,
      typical_month: month,
    });
    await addSource('tba', 20);
    await addListing({
      id: 'tba-far',
      date_status: 'tba',
      start_date: null,
      typical_month: faraway,
    });
    await addSource('tba-far', 20);
    expect(await reason('tba')).toBe('Dates not announced');
    expect(await reason('tba-far')).toBeNull();
  });

  it('never lists archived listings', async () => {
    await addListing({ id: 'gone', status: 'archived' });
    expect(await readFreshness(env.DB, 'gone')).toBeNull();
    expect(await dueCount(env.DB)).toBe(0);
  });

  it('counts the listings that need a re-check', async () => {
    await addListing({ id: 'x', start_date: day(200) });
    await addSource('x', 40);
    await addListing({ id: 'y', start_date: day(200) });
    await addSource('y', 2);
    await addListing({ id: 'z', start_date: day(200), status: 'draft' });
    expect(await dueCount(env.DB)).toBe(2); // x (old) and z (never checked)
  });
});

describe('wording', () => {
  it('words the checked date', () => {
    expect(checkedLabel(null)).toBe('Not checked yet');
    expect(checkedLabel(0)).toBe('Checked today');
    expect(checkedLabel(1)).toBe('Checked 1 day ago');
    expect(checkedLabel(12)).toBe('Checked 12 days ago');
  });

  it('words the banner', () => {
    expect(bannerTitle('Starts in 26 days')).toBe('Needs re-check · starts in 26 days');
    expect(bannerTitle('Source older than 30 days')).toBe(
      'Needs re-check · source older than 30 days',
    );
    const f = { reason: 'x', days_since_check: 12, days_since_primary: 12, source_url: null };
    expect(bannerDetail(f)).toBe(
      'Primary source last checked 12 days ago. Confirm the date, time and cost on the official site.',
    );
    expect(bannerDetail({ ...f, days_since_primary: null })).toContain('hasn’t been checked yet');
  });
});

describe('markChecked', () => {
  it('stamps the primary source, clears the reason and writes the audit log', async () => {
    await addListing({ id: 'm', start_date: day(20), updated_at: '2026-12-01T00:00:00Z' });
    await addSource('m', 12);
    await addSource('m', 99, false);
    expect(await reason('m')).toBe('Starts in 20 days');

    const result = await markChecked(env.DB, 'me@example.com', 'm');
    expect(result).toMatchObject({ ok: true, checked: day(0) });
    expect(await reason('m')).toBeNull();

    const rows = await env.DB.prepare(
      'SELECT is_primary, last_checked FROM listing_sources WHERE listing_id = ? ORDER BY is_primary DESC',
    )
      .bind('m')
      .all<{ is_primary: number; last_checked: string }>();
    expect(rows.results[0]!.last_checked).toBe(day(0));
    expect(rows.results[1]!.last_checked).toBe(day(-99)); // the other source is left alone

    const updated = await env.DB.prepare('SELECT updated_at FROM listings WHERE id = ?')
      .bind('m')
      .first<{ updated_at: string }>();
    expect(updated?.updated_at).toBe('2026-12-01T00:00:00Z');

    const log = await env.DB.prepare(
      "SELECT user_email, action FROM audit_log WHERE entity_id = 'm' AND action = 'check'",
    ).first<{ user_email: string; action: string }>();
    expect(log).toEqual({ user_email: 'me@example.com', action: 'check' });
  });

  it('refuses a missing listing, an archived one, and one without a source', async () => {
    await addListing({ id: 'nosrc' });
    await addListing({ id: 'arch', status: 'archived' });
    await addSource('arch', 5);
    expect(await markChecked(env.DB, 'me@example.com', 'nope')).toMatchObject({ status: 404 });
    expect(await markChecked(env.DB, 'me@example.com', 'arch')).toMatchObject({ status: 409 });
    expect(await markChecked(env.DB, 'me@example.com', 'nosrc')).toMatchObject({ status: 409 });
  });
});

describe('the Listings table', () => {
  const any: TableQuery = parseTableQuery(new URLSearchParams());

  beforeEach(async () => {
    await addListing({ id: 'due-one', start_date: day(200) });
    await addSource('due-one', 40);
    await addListing({ id: 'fine', start_date: day(201) });
    await addSource('fine', 1);
  });

  it('reads the filter from the address', () => {
    expect(parseTableQuery(new URLSearchParams('due=1')).due).toBe(true);
    expect(parseTableQuery(new URLSearchParams('due=yes')).due).toBe(false);
    expect(any.due).toBe(false);
  });

  it('shows each listing’s reason and last check, and filters to the ones that need one', async () => {
    const all = await queryListings(env.DB, any);
    const byId = Object.fromEntries(all.rows.map((r) => [r.id, r]));
    expect(byId['due-one']).toMatchObject({
      recheck_reason: 'Source older than 30 days',
      days_since_check: 40,
    });
    expect(byId['fine']).toMatchObject({ recheck_reason: null, days_since_check: 1 });

    const due = await queryListings(env.DB, { ...any, due: true });
    expect(due.rows.map((r) => r.id)).toEqual(['due-one']);
    expect(due.total).toBe(1);
  });

  it('counts the re-checks within the other filters', async () => {
    expect(await dueInView(env.DB, any)).toBe(1);
    expect(await dueInView(env.DB, { ...any, due: true })).toBe(1);
    expect(await dueInView(env.DB, { ...any, country: 'jp' })).toBe(0);
    expect(await dueInView(env.DB, { ...any, q: 'fine' })).toBe(0);
  });
});
