// The nightly job that creates next year's edition of a yearly series.
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { createNextEditions, runNightly } from '../../src/jobs/next-edition';
import { addListing, resetData } from './fixtures';

const NOW = new Date('2027-01-04T00:15:00Z'); // 08:15 on 4 Jan in Singapore

async function addSeries(
  id: string,
  pattern: string,
  rule: string | null,
  extra: { calendar?: [number, string, string | null][] } = {},
) {
  await env.DB.prepare(
    "INSERT INTO series (id, country_id, date_pattern, pattern_rule, usually_text, usual_month, created_at) VALUES (?, 'sg', ?, ?, 'Usually November', 11, '2025-01-01')",
  )
    .bind(id, pattern, rule)
    .run();
  for (const [year, start, end] of extra.calendar ?? []) {
    await env.DB.prepare(
      "INSERT INTO calendar_dates (series_id, year, start_date, end_date, source_url, entered_by, entered_at) VALUES (?, ?, ?, ?, 'https://example.com/d', 'me@example.com', '2026-01-01')",
    )
      .bind(id, year, start, end)
      .run();
  }
}

/** Last year's edition: published, ended 3 Jan 2027. */
async function addEdition(seriesId: string, over: Record<string, string | number | null> = {}) {
  await addListing({
    id: `${seriesId}-2026`,
    name: 'Christmas on A Great Street',
    series_id: seriesId,
    edition_year: 2026,
    start_date: '2026-11-17',
    end_date: '2027-01-03',
    ...over,
  });
}

async function listing(id: string) {
  return env.DB.prepare('SELECT * FROM listings WHERE id = ?')
    .bind(id)
    .first<Record<string, unknown>>();
}

beforeEach(async () => {
  await resetData();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM audit_log'),
    env.DB.prepare("DELETE FROM settings WHERE key = 'auto_publish_fixed_editions'"),
  ]);
});

describe('createNextEditions', () => {
  it('rolls a fixed-date series over and publishes it, with the sources unchecked', async () => {
    await addSeries('xmas', 'fixed', '11-17/01-03');
    await addEdition('xmas', {
      cost_text: 'Free',
      is_free: 1,
      venue_name: 'Orchard Road',
      organiser_name: 'Orchard Road Business Association',
    });
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO listing_sources (listing_id, url, domain, note, last_checked, is_primary) VALUES ('xmas-2026', 'https://example.com/xmas', 'example.com', 'dates', '2026-12-30', 1)",
      ),
      env.DB.prepare(
        "INSERT INTO listing_times (listing_id, days, start_time, end_time, sort) VALUES ('xmas-2026', 'all', '19:00', '23:00', 0)",
      ),
    ]);

    const result = await createNextEditions(env.DB, NOW);
    expect(result).toEqual({
      created: [{ id: 'xmas-2027', from: 'xmas-2026', status: 'published' }],
      failed: [],
    });

    expect(await listing('xmas-2027')).toMatchObject({
      series_id: 'xmas',
      edition_year: 2027,
      name: 'Christmas on A Great Street',
      status: 'published',
      date_status: 'confirmed',
      start_date: '2027-11-17',
      end_date: '2028-01-03',
      venue_name: 'Orchard Road',
      cost_text: 'Free',
      is_free: 1,
      organiser_name: 'Orchard Road Business Association',
      published_at: NOW.toISOString(),
      change_status: 'none',
      festival_id: null,
      claimed_at: null,
    });
    // The earlier edition is left as it was.
    expect(await listing('xmas-2026')).toMatchObject({
      status: 'published',
      end_date: '2027-01-03',
    });

    const source = await env.DB.prepare(
      "SELECT url, note, last_checked, is_primary FROM listing_sources WHERE listing_id = 'xmas-2027'",
    ).first();
    expect(source).toEqual({
      url: 'https://example.com/xmas',
      note: 'dates',
      last_checked: null,
      is_primary: 1,
    });
    const time = await env.DB.prepare(
      "SELECT start_time, end_time FROM listing_times WHERE listing_id = 'xmas-2027'",
    ).first();
    expect(time).toEqual({ start_time: '19:00', end_time: '23:00' });

    const log = await env.DB.prepare('SELECT user_email, action, entity_id FROM audit_log').all();
    expect(log.results).toEqual([
      { user_email: 'system', action: 'create', entity_id: 'xmas-2027' },
    ]);
  });

  it('is safe to run again: nothing more is created', async () => {
    await addSeries('xmas', 'fixed', '11-17/01-03');
    await addEdition('xmas');
    await createNextEditions(env.DB, NOW);
    const again = await createNextEditions(env.DB, new Date('2027-01-05T00:15:00Z'));
    expect(again.created).toEqual([]);
    const count = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM listings WHERE series_id = 'xmas'",
    ).first<{ n: number }>();
    expect(count?.n).toBe(2);
  });

  it('waits for the day after the edition ends, on the venue’s calendar', async () => {
    await addSeries('xmas', 'fixed', '11-17/01-03');
    await addEdition('xmas');
    // 3 Jan in Singapore until 16:00 UTC: it ends today, so nothing yet.
    expect((await createNextEditions(env.DB, new Date('2027-01-03T15:59:00Z'))).created).toEqual(
      [],
    );
    expect(
      (await createNextEditions(env.DB, new Date('2027-01-03T16:01:00Z'))).created,
    ).toHaveLength(1);
  });

  it('makes weekday-rule and calendar editions drafts that wait for a check', async () => {
    await addSeries('market', 'weekday_rule', 'FREQ=YEARLY;BYMONTH=2;BYDAY=1FR');
    await addEdition('market', {
      name: 'Market',
      start_date: '2026-02-06',
      end_date: '2026-02-06',
    });
    await addSeries('thai', 'calendar', null, { calendar: [[2027, '2027-01-22', '2027-01-23']] });
    await addEdition('thai', { name: 'Thai', start_date: '2026-02-01', end_date: '2026-02-01' });

    const r = await createNextEditions(env.DB, NOW);
    expect(r.created.map((c) => [c.id, c.status])).toEqual([
      ['market-2027', 'draft'],
      ['thai-2027', 'draft'],
    ]);
    expect(await listing('market-2027')).toMatchObject({
      date_status: 'expected',
      start_date: '2027-02-05',
      end_date: null,
    });
    expect(await listing('thai-2027')).toMatchObject({
      date_status: 'expected',
      start_date: '2027-01-22',
      end_date: '2027-01-23',
    });
  });

  it('makes a calendar edition with no dates entered, or an announced one, to be announced', async () => {
    await addSeries('thai', 'calendar', null);
    await addEdition('thai', { name: 'Thai', start_date: '2026-02-01', end_date: null });
    await addSeries('mid', 'announced', null);
    await addEdition('mid', { name: 'Mid', start_date: '2026-09-25', end_date: null });

    await createNextEditions(env.DB, NOW);
    for (const id of ['thai-2027', 'mid-2027']) {
      expect(await listing(id)).toMatchObject({
        status: 'draft',
        date_status: 'tba',
        start_date: null,
        end_date: null,
      });
    }
  });

  it('leaves a fixed-date edition as a draft when automatic publishing is switched off', async () => {
    await env.DB.prepare(
      "INSERT INTO settings (key, value) VALUES ('auto_publish_fixed_editions', '0')",
    ).run();
    await addSeries('xmas', 'fixed', '11-17/01-03');
    await addEdition('xmas');
    const r = await createNextEditions(env.DB, NOW);
    expect(r.created[0]?.status).toBe('draft');
    expect(await listing('xmas-2027')).toMatchObject({ status: 'draft', published_at: null });
  });

  it('only rolls over the newest edition, and only when it is published', async () => {
    await addSeries('a', 'fixed', '11-17/01-03');
    await addEdition('a', { status: 'draft' });
    await addSeries('b', 'fixed', '11-17/01-03');
    await addEdition('b', { status: 'archived' });
    await addSeries('c', 'fixed', '11-17/01-03');
    await addEdition('c');
    await addListing({
      id: 'c-2027',
      series_id: 'c',
      edition_year: 2027,
      start_date: '2027-11-17',
      end_date: '2028-01-03',
    });
    expect((await createNextEditions(env.DB, NOW)).created).toEqual([]);
  });

  it('does not carry over the festival link, a notice or a claim', async () => {
    await addListing({ id: 'fest', name: 'Festival', status: 'published' });
    await addSeries('ev', 'fixed', '12-24');
    await addEdition('ev', {
      name: 'Party',
      kind: 'event',
      festival_id: 'fest',
      start_date: '2026-12-24',
      end_date: null,
      change_status: 'postponed',
      rescheduled_from: '2026-12-20',
      claimed_at: '2026-06-01T00:00:00Z',
      claimed_by_email: 'org@example.com',
    });
    await createNextEditions(env.DB, NOW);
    expect(await listing('ev-2027')).toMatchObject({
      festival_id: null,
      change_status: 'none',
      rescheduled_from: null,
      claimed_at: null,
      claimed_by_email: null,
      start_date: '2027-12-24',
    });
  });

  it('picks another id when the usual one is taken', async () => {
    await addSeries('xmas', 'fixed', '11-17/01-03');
    await addEdition('xmas');
    await addListing({ id: 'xmas-2027', name: 'Something else' });
    const r = await createNextEditions(env.DB, NOW);
    expect(r.created[0]?.id).toBe('xmas-2027-2');
  });

  it('runNightly logs and carries on rather than throwing', async () => {
    await addSeries('xmas', 'fixed', '11-17/01-03');
    await addEdition('xmas');
    await expect(runNightly(env, NOW)).resolves.toBeUndefined();
    expect(await listing('xmas-2027')).not.toBeNull();
    await expect(runNightly({ DB: {} as D1Database }, NOW)).resolves.toBeUndefined();
  });
});
